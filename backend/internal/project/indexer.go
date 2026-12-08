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

// indexFile is the lightweight metadata the indexer needs. Full Node copies
// would multiply memory on 100k+ snapshots.
type indexFile struct {
	ID         string
	Path       string
	Name       string
	Extension  string
	Language   string
	ModifiedAt string
	Size       int64
	MTimeNS    int64
}

type readResult struct {
	doc      *search.Document
	analysis *intel.Analysis
	err      error
	upToDate bool
}

func indexFileFromNode(node *Node) indexFile {
	return indexFile{
		ID:         node.ID,
		Path:       node.Path,
		Name:       node.Name,
		Extension:  node.Extension,
		Language:   node.Language,
		ModifiedAt: node.ModifiedAt,
		Size:       node.Size,
		MTimeNS:    node.MTimeNS,
	}
}

func (m *Manager) scheduleIndex(snapshot *Snapshot) {
	if m.searchIndex == nil || snapshot == nil {
		return
	}
	m.indexMu.Lock()
	if m.indexClosed {
		m.indexMu.Unlock()
		return
	}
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
	var file *indexFile
	if node != nil && node.Type == "file" {
		copied := indexFileFromNode(node)
		file = &copied
	}
	m.mu.RUnlock()
	if file == nil {
		return
	}
	m.indexMu.Lock()
	if m.indexClosed {
		m.indexMu.Unlock()
		return
	}
	m.indexWG.Add(1)
	m.indexMu.Unlock()
	go func() {
		defer m.indexWG.Done()
		m.indexOne(m.ctx, projectID, root, *file)
	}()
}

func (m *Manager) indexOne(ctx context.Context, projectID, root string, file indexFile) {
	if IsKnownBinary(file.Name) || file.Size > m.opts.IndexMaxFileBytes || file.Size == 0 {
		_ = m.searchIndex.Delete(ctx, projectID, file.ID)
		if m.intelStore != nil {
			_ = m.intelStore.DeleteFile(ctx, projectID, file.ID)
			m.bumpIntelEpoch()
		}
		return
	}
	content, binary, err := readIndexContent(root, file.Path, m.opts.IndexMaxFileBytes)
	if err != nil || binary {
		_ = m.searchIndex.Delete(ctx, projectID, file.ID)
		if m.intelStore != nil {
			_ = m.intelStore.DeleteFile(ctx, projectID, file.ID)
			m.bumpIntelEpoch()
		}
		return
	}
	_ = m.searchIndex.Upsert(ctx, search.Document{
		ProjectID:  projectID,
		FileID:     file.ID,
		Path:       file.Path,
		Name:       file.Name,
		Extension:  file.Extension,
		Language:   file.Language,
		Size:       file.Size,
		ModifiedAt: file.ModifiedAt,
		MTimeNS:    file.MTimeNS,
		Content:    content,
		LineCount:  lineCount(content),
	})
	if m.intelStore != nil {
		analysis := intel.Analyze(file.ID, file.Path, file.Language, content)
		if err := m.intelStore.Replace(ctx, projectID, analysis); err != nil {
			m.logger.Warn("index intelligence", "error", err)
		} else {
			m.bumpIntelEpoch()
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
	files := make([]indexFile, 0, len(snapshot.Nodes))
	for _, node := range snapshot.Nodes {
		if node.Type != "file" {
			continue
		}
		files = append(files, indexFileFromNode(node))
	}
	m.mu.RUnlock()

	started := time.Now().UTC().Format(time.RFC3339)
	status := search.Status{ProjectID: projectID, State: "indexing", StartedAt: started}
	m.searchIndex.SetStatus(status)
	m.broadcast("search.index.progress", status)

	keep := make(map[string]struct{}, len(files))
	candidates := make([]indexFile, 0, len(files))
	var totalBytes int64
	for index := range files {
		file := &files[index]
		if IsKnownBinary(file.Name) || file.Size == 0 || file.Size > m.opts.IndexMaxFileBytes {
			status.Skipped++
			continue
		}
		if totalBytes+file.Size > m.opts.IndexMaxBytes {
			status.Truncated = true
			continue
		}
		totalBytes += file.Size
		keep[file.ID] = struct{}{}
		candidates = append(candidates, *file)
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

	jobs := make(chan indexFile)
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
			for file := range jobs {
				select {
				case <-ctx.Done():
					return
				default:
				}
				upToDate, checkErr := m.searchIndex.FileUpToDate(ctx, projectID, file.ID, file.Size, file.MTimeNS)
				if checkErr == nil && upToDate {
					if !sendReadResult(ctx, results, readResult{upToDate: true}) {
						return
					}
					continue
				}
				content, binary, err := readIndexContent(root, file.Path, m.opts.IndexMaxFileBytes)
				if err != nil || binary {
					_ = m.searchIndex.Delete(ctx, projectID, file.ID)
					if m.intelStore != nil {
						_ = m.intelStore.DeleteFile(ctx, projectID, file.ID)
						m.bumpIntelEpoch()
					}
					if !sendReadResult(ctx, results, readResult{err: err}) {
						return
					}
					continue
				}
				doc := &search.Document{
					ProjectID:  projectID,
					FileID:     file.ID,
					Path:       file.Path,
					Name:       file.Name,
					Extension:  file.Extension,
					Language:   file.Language,
					Size:       file.Size,
					ModifiedAt: file.ModifiedAt,
					MTimeNS:    file.MTimeNS,
					Content:    content,
					LineCount:  lineCount(content),
				}
				analysis := intel.Analyze(file.ID, file.Path, file.Language, content)
				if !sendReadResult(ctx, results, readResult{doc: doc, analysis: &analysis}) {
					return
				}
			}
		}()
	}

	go func() {
		defer close(jobs)
		for _, file := range candidates {
			select {
			case <-ctx.Done():
				return
			case jobs <- file:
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
			} else {
				m.bumpIntelEpoch()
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
		m.mu.RLock()
		current := m.active
		m.mu.RUnlock()
		if current != snapshot {
			return
		}
		status.State = "ready"
	}
	status.Indexed = indexed
	status.Bytes = indexedBytes
	status.Current = ""
	status.FinishedAt = time.Now().UTC().Format(time.RFC3339)
	m.searchIndex.SetStatus(status)
	m.broadcast("search.index.ready", status)
	if m.intelStore != nil {
		m.bumpIntelEpoch()
	}
	_ = totalBytes
}

func readIndexContent(root, relative string, maxBytes int64) (string, bool, error) {
	absolute, err := SecureResolve(root, relative)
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
	file, err := openRooted(root, relative)
	if err != nil {
		return "", false, err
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

// Kept as a small helper for tests and future instrumentation.

func sendReadResult(ctx context.Context, results chan<- readResult, result readResult) bool {
	select {
	case results <- result:
		return true
	case <-ctx.Done():
		return false
	}
}
