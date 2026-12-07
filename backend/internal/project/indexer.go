package project

import (
	"context"
	"io"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/codemap-dev/codemap/backend/internal/intel"
	"github.com/codemap-dev/codemap/backend/internal/search"
)

type indexCandidate struct {
	node *Node
}

type indexJob struct {
	doc *search.Document
	err error
}

func (m *Manager) scheduleIndex(snapshot *Snapshot) {
	if m.searchIndex == nil || snapshot == nil {
		return
	}
	m.indexMu.Lock()
	if m.indexCancel != nil {
		m.indexCancel()
	}
	ctx, cancel := context.WithCancel(m.ctx)
	m.indexCancel = cancel
	m.indexWG.Add(1)
	m.indexMu.Unlock()
	m.searchIndex.SetStatus(search.Status{
		ProjectID: snapshot.Summary.ID,
		State:     "indexing",
		StartedAt: time.Now().UTC().Format(time.RFC3339),
	})

	go func() {
		defer m.indexWG.Done()
		m.indexProject(ctx, snapshot)
	}()
}

func (m *Manager) scheduleFileReindex(projectID, relative string) {
	if m.searchIndex == nil {
		return
	}
	m.mu.RLock()
	snapshot := m.active
	if snapshot == nil || snapshot.Summary.ID != projectID {
		m.mu.RUnlock()
		return
	}
	node := snapshot.ByPath[relative]
	root := snapshot.Summary.Root
	var copy *Node
	if node != nil && node.Type == "file" {
		copied := copyNode(node)
		copy = &copied
	}
	m.mu.RUnlock()
	if copy == nil {
		return
	}
	m.indexWG.Add(1)
	go func() {
		defer m.indexWG.Done()
		m.indexOne(context.Background(), projectID, root, copy)
	}()
}

func (m *Manager) indexOne(ctx context.Context, projectID, root string, node *Node) {
	if node == nil || IsKnownBinary(node.Name) || node.Size > m.opts.IndexMaxFileBytes || node.Size == 0 {
		_ = m.searchIndex.Delete(ctx, projectID, nodeID(node))
		return
	}
	content, binary, err := readIndexContent(root, node, m.opts.IndexMaxFileBytes)
	if err != nil || binary {
		_ = m.searchIndex.Delete(ctx, projectID, nodeID(node))
		return
	}
	_ = m.searchIndex.Upsert(ctx, search.Document{
		ProjectID:  projectID,
		FileID:     node.ID,
		Path:       node.Path,
		Name:       node.Name,
		Extension:  node.Extension,
		Language:   node.Language,
		Size:       node.Size,
		ModifiedAt: node.ModifiedAt,
		MTimeNS:    node.MTimeNS,
		Content:    content,
		LineCount:  lineCount(content),
	})
	if m.intelStore != nil {
		analysis := intel.Analyze(node.ID, node.Path, node.Language, content)
		if err := m.intelStore.Replace(ctx, projectID, analysis); err != nil {
			m.logger.Warn("index intelligence", "error", err)
		}
	}
}

func (m *Manager) indexProject(ctx context.Context, snapshot *Snapshot) {
	m.mu.RLock()
	if m.active != snapshot {
		m.mu.RUnlock()
		return
	}
	projectID := snapshot.Summary.ID
	root := snapshot.Summary.Root
	nodes := make([]Node, 0, len(snapshot.Nodes))
	for _, node := range snapshot.Nodes {
		nodes = append(nodes, copyNode(node))
	}
	m.mu.RUnlock()

	started := time.Now().UTC().Format(time.RFC3339)
	status := search.Status{ProjectID: projectID, State: "indexing", StartedAt: started}
	m.searchIndex.SetStatus(status)
	m.broadcast("search.index.progress", status)

	keep := make(map[string]struct{}, len(nodes))
	candidates := make([]*Node, 0, len(nodes))
	var totalBytes int64
	for index := range nodes {
		node := &nodes[index]
		if node.Type != "file" {
			continue
		}
		keep[node.ID] = struct{}{}
		if IsKnownBinary(node.Name) || node.Size == 0 || node.Size > m.opts.IndexMaxFileBytes {
			status.Skipped++
			continue
		}
		if totalBytes+node.Size > m.opts.IndexMaxBytes {
			status.Truncated = true
			continue
		}
		totalBytes += node.Size
		candidates = append(candidates, node)
	}
	status.Total = len(candidates)
	if _, err := m.searchIndex.Prune(ctx, projectID, keep); err != nil {
		m.logger.Warn("prune search index", "error", err)
	}
	if m.intelStore != nil {
		if err := m.intelStore.Prune(ctx, projectID, keep); err != nil {
			m.logger.Warn("prune intelligence index", "error", err)
		}
	}
	m.searchIndex.SetStatus(status)
	m.broadcast("search.index.progress", status)

	type readResult struct {
		doc      *search.Document
		analysis *intel.Analysis
		err      error
		upToDate bool
	}
	jobs := make(chan *Node)
	results := make(chan readResult, 64)
	workers := m.opts.IndexWorkers
	if workers < 1 {
		workers = 1
	}
	if workers > 8 {
		workers = 8
	}
	var workerWG sync.WaitGroup
	for worker := 0; worker < workers; worker++ {
		workerWG.Add(1)
		go func() {
			defer workerWG.Done()
			for node := range jobs {
				select {
				case <-ctx.Done():
					return
				default:
				}
				upToDate, checkErr := m.searchIndex.FileUpToDate(ctx, projectID, node.ID, node.Size, node.MTimeNS)
				if checkErr == nil && upToDate {
					results <- readResult{upToDate: true}
					continue
				}
				content, binary, err := readIndexContent(root, node, m.opts.IndexMaxFileBytes)
				if err != nil || binary {
					results <- readResult{err: err}
					continue
				}
				doc := &search.Document{
					ProjectID:  projectID,
					FileID:     node.ID,
					Path:       node.Path,
					Name:       node.Name,
					Extension:  node.Extension,
					Language:   node.Language,
					Size:       node.Size,
					ModifiedAt: node.ModifiedAt,
					MTimeNS:    node.MTimeNS,
					Content:    content,
					LineCount:  lineCount(content),
				}
				analysis := intel.Analyze(node.ID, node.Path, node.Language, content)
				results <- readResult{doc: doc, analysis: &analysis}
			}
		}()
	}

	go func() {
		defer close(jobs)
		for _, node := range candidates {
			select {
			case <-ctx.Done():
				return
			case jobs <- node:
			}
		}
	}()
	go func() {
		workerWG.Wait()
		close(results)
	}()

	var indexed int
	var indexedBytes int64
	var batch []search.Document
	var analyses []intel.Analysis
	lastBroadcast := time.Now()
	flush := func() {
		if len(batch) == 0 {
			return
		}
		if err := m.searchIndex.UpsertBatch(ctx, batch); err != nil {
			m.logger.Warn("index batch", "error", err)
			status.Skipped += len(batch)
		}
		if m.intelStore != nil && len(analyses) > 0 {
			if err := m.intelStore.ReplaceBatch(ctx, projectID, analyses); err != nil {
				m.logger.Warn("index intelligence batch", "error", err)
			}
		}
		batch = batch[:0]
		analyses = analyses[:0]
	}
	for result := range results {
		if ctx.Err() != nil {
			break
		}
		if result.upToDate {
			indexed++
		} else if result.err != nil || result.doc == nil {
			status.Skipped++
		} else {
			status.Current = result.doc.Path
			batch = append(batch, *result.doc)
			if result.analysis != nil {
				analyses = append(analyses, *result.analysis)
			}
			indexed++
			indexedBytes += result.doc.Size
			if len(batch) >= 64 {
				flush()
			}
		}
		status.Indexed = indexed
		status.Bytes = indexedBytes
		if time.Since(lastBroadcast) >= 300*time.Millisecond {
			flush()
			m.searchIndex.SetStatus(status)
			m.broadcast("search.index.progress", status)
			lastBroadcast = time.Now()
		}
	}
	flush()
	if ctx.Err() != nil {
		status.State = "cancelled"
	} else {
		status.State = "ready"
	}
	status.Indexed = indexed
	status.Bytes = indexedBytes
	status.Current = ""
	status.FinishedAt = time.Now().UTC().Format(time.RFC3339)
	m.searchIndex.SetStatus(status)
	m.broadcast("search.index.ready", status)
	_ = totalBytes
}

func readIndexContent(root string, node *Node, maxBytes int64) (string, bool, error) {
	if node == nil {
		return "", false, ErrNotFound
	}
	absolute, err := SecureResolve(root, node.Path)
	if err != nil {
		return "", false, err
	}
	info, err := os.Lstat(absolute)
	if err != nil {
		return "", false, ErrNotFound
	}
	if !info.Mode().IsRegular() || info.Size() > maxBytes {
		return "", true, nil
	}
	file, err := os.Open(absolute)
	if err != nil {
		return "", false, ErrForbidden
	}
	defer file.Close()
	openedInfo, err := file.Stat()
	if err != nil || !os.SameFile(info, openedInfo) {
		return "", false, ErrForbidden
	}
	data, err := io.ReadAll(io.LimitReader(file, maxBytes+1))
	if err != nil {
		return "", false, err
	}
	if int64(len(data)) > maxBytes {
		return "", true, nil
	}
	if encodingBinary(data) {
		return "", true, nil
	}
	text, valid := textPrefix(data, false)
	if !valid {
		return "", true, nil
	}
	if len(text) >= 3 && text[0] == 0xEF && text[1] == 0xBB && text[2] == 0xBF {
		text = text[3:]
	}
	return string(text), false, nil
}

func lineCount(content string) int {
	if content == "" {
		return 0
	}
	return strings.Count(content, "\n") + 1
}

func nodeID(node *Node) string {
	if node == nil {
		return ""
	}
	return node.ID
}

// Kept as a small helper for tests and future instrumentation.
