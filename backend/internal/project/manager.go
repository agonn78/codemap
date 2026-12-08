package project

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/codemap-dev/codemap/backend/internal/intel"
	"github.com/codemap-dev/codemap/backend/internal/realtime"
	"github.com/codemap-dev/codemap/backend/internal/search"
	"github.com/codemap-dev/codemap/backend/internal/store"
	"github.com/codemap-dev/codemap/backend/internal/watcher"
)

var errProjectMissing = store.ErrProjectNotFound

type ManagerOptions struct {
	MaxNodes          int
	MaxDepth          int
	ContentChunkBytes int64
	IndexMaxFileBytes int64
	IndexMaxBytes     int64
	IndexWorkers      int
}

type watchEvent struct {
	Path string `json:"path"`
	Op   string `json:"op"`
}

type Manager struct {
	ctx         context.Context
	cancel      context.CancelFunc
	store       *store.Store
	hub         *realtime.Hub
	logger      *slog.Logger
	opts        ManagerOptions
	searchIndex *search.Index
	intelStore  *intel.Store
	indexMu     sync.Mutex
	indexCancel context.CancelFunc
	indexWG     sync.WaitGroup
	indexClosed bool

	scanMu     sync.Mutex
	mu         sync.RWMutex
	active     *Snapshot
	revision   uint64
	intelEpoch uint64

	relationsMu    sync.Mutex
	relationsCache *relationsCacheEntry

	watcher *watcher.Watcher

	tokenMu sync.Mutex
	tokens  map[string]tokenEntry

	eventsMu       sync.Mutex
	pending        map[string]string
	pendingRoot    string
	eventTimer     *time.Timer
	refreshMu      sync.Mutex
	refreshing     bool
	refreshQueued  bool
	refreshStartMu sync.Mutex
	refreshWG      sync.WaitGroup

	closed bool
}

func NewManager(parent context.Context, st *store.Store, hub *realtime.Hub, logger *slog.Logger, options ManagerOptions) *Manager {
	if parent == nil {
		parent = context.Background()
	}
	if logger == nil {
		logger = slog.Default()
	}
	if options.MaxNodes <= 0 {
		options.MaxNodes = 200_000
	}
	if options.MaxDepth <= 0 {
		options.MaxDepth = 64
	}
	if options.ContentChunkBytes <= 0 {
		options.ContentChunkBytes = 512 * 1024
	}
	if options.IndexMaxFileBytes <= 0 {
		options.IndexMaxFileBytes = 1 * 1024 * 1024
	}
	if options.IndexMaxBytes <= 0 {
		options.IndexMaxBytes = 512 * 1024 * 1024
	}
	if options.IndexWorkers <= 0 {
		options.IndexWorkers = 4
	}
	var searchIndex *search.Index
	var indexErr error
	if st.Path() == ":memory:" {
		searchIndex, indexErr = search.New(st.DB(), logger)
	} else {
		indexPath := strings.TrimSuffix(st.Path(), filepath.Ext(st.Path())) + "-index.db"
		searchIndex, indexErr = search.Open(indexPath, logger)
	}
	if indexErr != nil {
		logger.Error("initialize content search", "error", indexErr)
		searchIndex = nil
	}
	var intelStore *intel.Store
	if searchIndex != nil {
		if store, intelErr := intel.New(searchIndex.DB()); intelErr != nil {
			logger.Error("initialize code intelligence", "error", intelErr)
		} else {
			intelStore = store
		}
	}
	ctx, cancel := context.WithCancel(parent)
	return &Manager{
		ctx:         ctx,
		cancel:      cancel,
		store:       st,
		hub:         hub,
		logger:      logger,
		opts:        options,
		searchIndex: searchIndex,
		intelStore:  intelStore,
		tokens:      make(map[string]tokenEntry),
		pending:     make(map[string]string),
	}
}

func (m *Manager) Close() {
	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return
	}
	m.closed = true
	activeWatcher := m.watcher
	m.watcher = nil
	m.mu.Unlock()

	m.cancel()
	// Stop producers before closing shared resources: a late watcher event or
	// refresh goroutine must not touch the index database after it is closed.
	if activeWatcher != nil {
		activeWatcher.Close()
	}

	m.eventsMu.Lock()
	if m.eventTimer != nil {
		m.eventTimer.Stop()
		m.eventTimer = nil
	}
	m.pending = make(map[string]string)
	m.eventsMu.Unlock()

	m.refreshStartMu.Lock()
	m.refreshStartMu.Unlock()
	m.refreshWG.Wait()

	m.indexMu.Lock()
	m.indexClosed = true
	if m.indexCancel != nil {
		m.indexCancel()
		m.indexCancel = nil
	}
	m.indexMu.Unlock()
	m.indexWG.Wait()
	if m.searchIndex != nil {
		if closeErr := m.searchIndex.Close(); closeErr != nil {
			m.logger.Warn("close search index", "error", closeErr)
		}
	}
}

func (m *Manager) OpenPath(ctx context.Context, root string, custom []string) (*ProjectSummary, error) {
	canonical, err := CanonicalRoot(root)
	if err != nil {
		return nil, err
	}
	projectID := ProjectIDForRoot(canonical)
	if custom == nil {
		if record, err := m.store.GetProject(ctx, projectID); err == nil {
			custom, _ = decodeExclusions(record.ExclusionsJSON)
		}
	}
	exclusions, err := NewExclusions(custom)
	if err != nil {
		return nil, err
	}

	m.scanMu.Lock()
	result, err := Scan(ctx, ScanOptions{
		Root:       canonical,
		Exclusions: exclusions,
		MaxNodes:   m.opts.MaxNodes,
		MaxDepth:   m.opts.MaxDepth,
	})
	m.scanMu.Unlock()
	if err != nil {
		return nil, err
	}

	snapshot := snapshotFromScan(result, exclusions, 1)
	m.mu.Lock()
	oldWatcher := m.watcher
	m.watcher = nil
	m.active = snapshot
	m.revision = 1
	m.closed = false
	m.mu.Unlock()
	if oldWatcher != nil {
		oldWatcher.Close()
	}
	m.persist(snapshot, exclusions)
	m.startWatcher(snapshot.Summary.ID, canonical, exclusions)
	m.scheduleIndex(snapshot)
	m.broadcast("project.opened", snapshot.Summary)
	return cloneSummary(&snapshot.Summary), nil
}

func (m *Manager) Refresh(ctx context.Context) (*ProjectSummary, error) {
	return m.refreshActive(ctx, "")
}

func (m *Manager) refreshActive(ctx context.Context, expectedProjectID string) (*ProjectSummary, error) {
	m.mu.RLock()
	closed := m.closed
	m.mu.RUnlock()
	if closed {
		return nil, ErrNoProject
	}
	m.scanMu.Lock()
	m.mu.RLock()
	active := m.active
	m.mu.RUnlock()
	if active == nil {
		m.scanMu.Unlock()
		return nil, ErrNoProject
	}
	if expectedProjectID != "" && active.Summary.ID != expectedProjectID {
		m.scanMu.Unlock()
		return nil, ErrNotFound
	}
	summary := active.Summary
	root := summary.Root
	custom := append([]string(nil), summary.Exclusions...)
	m.scanMu.Unlock()

	exclusions, err := NewExclusions(custom)
	if err != nil {
		return nil, err
	}
	m.broadcast("project.refreshing", map[string]any{"projectId": summary.ID})
	m.scanMu.Lock()
	result, err := Scan(ctx, ScanOptions{
		Root:       root,
		Exclusions: exclusions,
		MaxNodes:   m.opts.MaxNodes,
		MaxDepth:   m.opts.MaxDepth,
	})
	m.scanMu.Unlock()
	if err != nil {
		m.broadcast("project.error", map[string]any{"projectId": summary.ID, "message": err.Error()})
		return nil, err
	}

	m.mu.Lock()
	if m.active == nil || m.active.Summary.ID != summary.ID {
		m.mu.Unlock()
		return nil, ErrNotFound
	}
	m.revision++
	snapshot := snapshotFromScan(result, exclusions, m.revision)
	oldWatcher := m.watcher
	m.watcher = nil
	m.active = snapshot
	m.mu.Unlock()
	if oldWatcher != nil {
		oldWatcher.Close()
	}
	m.persist(snapshot, exclusions)
	m.startWatcher(snapshot.Summary.ID, root, exclusions)
	m.scheduleIndex(snapshot)
	m.broadcast("project.refreshed", snapshot.Summary)
	return cloneSummary(&snapshot.Summary), nil
}

func (m *Manager) SetExclusions(ctx context.Context, projectID string, patterns []string) (*ProjectSummary, error) {
	exclusions, err := NewExclusions(patterns)
	if err != nil {
		return nil, err
	}
	m.scanMu.Lock()
	m.mu.RLock()
	active := m.active
	m.mu.RUnlock()
	if active == nil {
		m.scanMu.Unlock()
		return nil, ErrNoProject
	}
	if active.Summary.ID != projectID {
		m.scanMu.Unlock()
		return nil, fmt.Errorf("%w: projet non actif", ErrInvalid)
	}
	root := active.Summary.Root
	m.scanMu.Unlock()

	m.scanMu.Lock()
	result, err := Scan(ctx, ScanOptions{
		Root:       root,
		Exclusions: exclusions,
		MaxNodes:   m.opts.MaxNodes,
		MaxDepth:   m.opts.MaxDepth,
	})
	m.scanMu.Unlock()
	if err != nil {
		return nil, err
	}

	m.mu.Lock()
	if m.active == nil || m.active.Summary.ID != projectID {
		m.mu.Unlock()
		return nil, ErrNotFound
	}
	m.revision++
	snapshot := snapshotFromScan(result, exclusions, m.revision)
	oldWatcher := m.watcher
	m.watcher = nil
	m.active = snapshot
	m.mu.Unlock()
	if oldWatcher != nil {
		oldWatcher.Close()
	}
	m.persist(snapshot, exclusions)
	m.startWatcher(projectID, root, exclusions)
	m.scheduleIndex(snapshot)
	m.broadcast("project.refreshed", snapshot.Summary)
	return cloneSummary(&snapshot.Summary), nil
}

func (m *Manager) Projects(ctx context.Context) (*ProjectsResponse, error) {
	records, err := m.store.ListProjects(ctx, 20)
	if err != nil {
		return nil, err
	}
	refs := make([]ProjectRef, 0, len(records))
	for _, record := range records {
		exclusions, _ := decodeExclusions(record.ExclusionsJSON)
		refs = append(refs, ProjectRef{
			ID:           record.ID,
			Name:         record.Name,
			Root:         record.Root,
			LastOpenedAt: record.LastOpenedAt.UTC().Format(time.RFC3339),
			Exclusions:   exclusions,
		})
	}
	m.mu.RLock()
	var active *ProjectSummary
	if m.active != nil {
		active = cloneSummary(&m.active.Summary)
	}
	m.mu.RUnlock()
	return &ProjectsResponse{Active: active, Projects: refs}, nil
}

func (m *Manager) ActiveSummary() *ProjectSummary {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if m.active == nil {
		return nil
	}
	return cloneSummary(&m.active.Summary)
}

func (m *Manager) Tree(offset, limit int) (*TreePage, error) {
	if offset < 0 {
		return nil, fmt.Errorf("%w: offset négatif", ErrInvalid)
	}
	if limit <= 0 {
		limit = 2000
	}
	if limit > 5000 {
		limit = 5000
	}
	m.mu.RLock()
	defer m.mu.RUnlock()
	if m.active == nil {
		return nil, ErrNoProject
	}
	total := len(m.active.Nodes)
	if offset > total {
		offset = total
	}
	end := offset + limit
	if end > total {
		end = total
	}
	nodes := make([]Node, 0, end-offset)
	for _, node := range m.active.Nodes[offset:end] {
		nodes = append(nodes, copyNode(node))
	}
	return &TreePage{
		Project:  *cloneSummary(&m.active.Summary),
		Revision: m.active.Summary.Revision,
		Total:    total,
		Offset:   offset,
		Limit:    limit,
		Nodes:    nodes,
	}, nil
}

func (m *Manager) File(id string) (*Node, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if m.active == nil {
		return nil, ErrNoProject
	}
	node := m.active.ByID[id]
	if node == nil || node.Type != "file" {
		return nil, ErrNotFound
	}
	if _, err := SecureResolve(m.active.Summary.Root, node.Path); err != nil {
		return nil, err
	}
	copied := copyNode(node)
	return &copied, nil
}

func (m *Manager) startWatcher(projectID, root string, exclusions *Exclusions) {
	m.mu.RLock()
	closed := m.closed
	m.mu.RUnlock()
	if closed {
		return
	}
	handle, err := watcher.New(
		m.ctx,
		root,
		m.logger,
		func(event watcher.Event) { m.onWatcherEvent(projectID, event) },
		watcher.WithExcluded(exclusions.Excluded),
		watcher.WithErrorHandler(func(err error) {
			m.logger.Warn("filesystem watcher", "error", err)
			m.broadcast("project.watch_error", map[string]any{"projectId": projectID, "message": err.Error()})
			m.requestRefresh(projectID)
		}),
	)
	if err != nil {
		m.logger.Warn("cannot watch project", "error", err)
		m.broadcast("project.watch_error", map[string]any{"projectId": projectID, "message": err.Error()})
		return
	}
	m.mu.Lock()
	if m.active != nil && m.active.Summary.ID == projectID && !m.closed {
		m.watcher = handle
	} else {
		handle.Close()
	}
	m.mu.Unlock()
}

func (m *Manager) onWatcherEvent(projectID string, event watcher.Event) {
	m.mu.RLock()
	closed := m.closed
	activeID := ""
	if m.active != nil {
		activeID = m.active.Summary.ID
	}
	m.mu.RUnlock()
	if closed || activeID != projectID {
		return
	}
	m.eventsMu.Lock()
	if m.pending == nil {
		m.pending = make(map[string]string)
	}
	if existing, ok := m.pending[event.Path]; ok {
		m.pending[event.Path] = mergeOps(existing, event.Op)
	} else {
		m.pending[event.Path] = event.Op
	}
	m.pendingRoot = projectID
	if m.eventTimer == nil {
		m.eventTimer = time.AfterFunc(300*time.Millisecond, m.flushEvents)
	}
	m.eventsMu.Unlock()
}

func (m *Manager) flushEvents() {
	m.eventsMu.Lock()
	events := make([]watchEvent, 0, len(m.pending))
	for pathValue, op := range m.pending {
		events = append(events, watchEvent{Path: pathValue, Op: op})
	}
	projectID := m.pendingRoot
	m.pending = make(map[string]string)
	m.eventTimer = nil
	m.eventsMu.Unlock()
	if len(events) == 0 {
		return
	}
	m.processEvents(projectID, events)
}

func (m *Manager) processEvents(projectID string, events []watchEvent) {
	m.mu.RLock()
	if m.active == nil || m.active.Summary.ID != projectID {
		m.mu.RUnlock()
		return
	}
	m.mu.RUnlock()

	m.broadcast("project.events", map[string]any{"projectId": projectID, "events": events})
	structural := false
	for _, event := range events {
		if requiresRescan(event.Op) {
			structural = true
			break
		}
		m.mu.RLock()
		node := m.active.ByPath[event.Path]
		m.mu.RUnlock()
		if node == nil || node.Type != "file" {
			structural = true
			break
		}
	}
	if structural {
		m.requestRefresh(projectID)
		return
	}

	updated := make([]Node, 0, len(events))
	for _, event := range events {
		node, err := m.updateFileMetadata(projectID, event.Path)
		if err != nil {
			structural = true
			break
		}
		updated = append(updated, *node)
	}
	if structural {
		m.requestRefresh(projectID)
		return
	}
	m.broadcast("project.files.updated", map[string]any{
		"projectId": projectID,
		"revision":  m.Revision(),
		"nodes":     updated,
	})
	for _, event := range events {
		m.scheduleFileReindex(projectID, event.Path)
	}
}

func (m *Manager) updateFileMetadata(projectID, relative string) (*Node, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.active == nil || m.active.Summary.ID != projectID {
		return nil, ErrNotFound
	}
	node := m.active.ByPath[relative]
	if node == nil || node.Type != "file" {
		return nil, ErrNotFound
	}
	absolute, err := SecureResolve(m.active.Summary.Root, relative)
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(absolute)
	if err != nil || !info.Mode().IsRegular() {
		return nil, ErrNotFound
	}
	delta := info.Size() - node.Size
	node.Size = info.Size()
	node.ModifiedAt = info.ModTime().UTC().Format(time.RFC3339)
	node.MTimeNS = info.ModTime().UnixNano()
	for parentID := node.ParentID; parentID != ""; {
		parent := m.active.ByID[parentID]
		if parent == nil {
			break
		}
		if parent.Stats != nil {
			parent.Stats.TotalBytes += delta
		}
		parentID = parent.ParentID
	}
	m.active.Summary.TotalBytes += delta
	m.revision++
	m.active.Summary.Revision = m.revision
	copied := copyNode(node)
	return &copied, nil
}

func (m *Manager) Revision() uint64 {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.revision
}

func (m *Manager) requestRefresh(projectID string) {
	// Serialise the closed check with refreshWG.Add so Close's Wait cannot
	// miss a refresh that starts concurrently with shutdown.
	m.refreshStartMu.Lock()
	m.mu.RLock()
	closed := m.closed
	m.mu.RUnlock()
	if closed {
		m.refreshStartMu.Unlock()
		return
	}
	m.refreshMu.Lock()
	if m.refreshing {
		m.refreshQueued = true
		m.refreshMu.Unlock()
		m.refreshStartMu.Unlock()
		return
	}
	m.refreshing = true
	m.refreshMu.Unlock()
	m.refreshWG.Add(1)
	m.refreshStartMu.Unlock()
	go func() {
		defer m.refreshWG.Done()
		m.refreshLoop(projectID)
	}()
}

func (m *Manager) refreshLoop(projectID string) {
	for {
		_, err := m.refreshActive(m.ctx, projectID)
		if err != nil {
			m.logger.Warn("project refresh failed", "error", err)
			m.broadcast("project.error", map[string]any{"projectId": projectID, "message": err.Error()})
		}
		m.refreshMu.Lock()
		if m.refreshQueued {
			m.refreshQueued = false
			m.refreshMu.Unlock()
			continue
		}
		m.refreshing = false
		m.refreshMu.Unlock()
		return
	}
}

func (m *Manager) persist(snapshot *Snapshot, exclusions *Exclusions) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	exclusionsJSON, _ := json.Marshal(exclusions.Custom())
	if exclusionsJSON == nil {
		exclusionsJSON = []byte("[]")
	}
	err := m.store.UpsertProject(ctx, store.Project{
		ID:             snapshot.Summary.ID,
		Root:           snapshot.Summary.Root,
		Name:           snapshot.Summary.Name,
		ExclusionsJSON: string(exclusionsJSON),
		LastOpenedAt:   time.Now().UTC(),
	})
	if err != nil {
		m.logger.Warn("persist project", "error", err)
	}
}

func (m *Manager) broadcast(eventType string, payload any) {
	if m.hub != nil {
		m.hub.Broadcast(realtime.Event{Type: eventType, Payload: payload})
	}
}

func snapshotFromScan(result *ScanResult, exclusions *Exclusions, revision uint64) *Snapshot {
	summary := ProjectSummary{
		ID:         result.ProjectID,
		Name:       result.Name,
		Root:       result.Root,
		Files:      result.Files,
		Folders:    result.Folders,
		TotalBytes: result.TotalBytes,
		MaxDepth:   result.MaxDepth,
		Exclusions: exclusions.Custom(),
		Truncated:  result.Truncated,
		Warnings:   result.Warnings,
		ScanMs:     float64(result.Duration.Microseconds()) / 1000,
		Revision:   revision,
		OpenedAt:   time.Now().UTC().Format(time.RFC3339),
	}
	return &Snapshot{Summary: summary, Nodes: result.Nodes, ByID: result.ByID, ByPath: result.ByPath}
}

func cloneSummary(summary *ProjectSummary) *ProjectSummary {
	copied := *summary
	copied.Exclusions = append([]string{}, summary.Exclusions...)
	copied.Warnings = append([]string{}, summary.Warnings...)
	return &copied
}

func decodeExclusions(raw string) ([]string, error) {
	if strings.TrimSpace(raw) == "" {
		return []string{}, nil
	}
	var values []string
	if err := json.Unmarshal([]byte(raw), &values); err != nil {
		return nil, fmt.Errorf("exclusions invalides: %w", err)
	}
	return ValidateExclusions(values)
}

func mergeOps(a, b string) string {
	if strings.Contains(a, b) {
		return a
	}
	if strings.Contains(b, a) {
		return b
	}
	return a + "+" + b
}

func requiresRescan(op string) bool {
	for _, part := range strings.Split(op, "+") {
		switch part {
		case "create", "remove", "rename":
			return true
		}
	}
	return false
}

func (m *Manager) RootForProject(projectID string) (string, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if m.active == nil || m.active.Summary.ID != projectID {
		return "", ErrNotFound
	}
	return filepath.Clean(m.active.Summary.Root), nil
}
