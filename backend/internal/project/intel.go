package project

import (
	"context"
	"fmt"
	"strings"

	"github.com/codemap-dev/codemap/backend/internal/intel"
)

type relationsCacheEntry struct {
	key   string
	index *intel.RelationsIndex
}

// SymbolResponse lists the declarations extracted from one file.
type SymbolResponse struct {
	FileID   string         `json:"fileId"`
	Path     string         `json:"path"`
	Language string         `json:"language"`
	Symbols  []intel.Symbol `json:"symbols"`
}

// DependencyResponse lists the outgoing imports of one file.
type DependencyResponse struct {
	FileID       string             `json:"fileId"`
	Path         string             `json:"path"`
	Dependencies []intel.Dependency `json:"dependencies"`
}

func (m *Manager) fileRefs(snapshot *Snapshot) []intel.FileRef {
	m.mu.RLock()
	defer m.mu.RUnlock()
	refs := make([]intel.FileRef, 0, len(snapshot.Nodes))
	for _, node := range snapshot.Nodes {
		if node.Type != "file" {
			continue
		}
		refs = append(refs, intel.FileRef{ID: node.ID, Path: node.Path, Language: node.Language})
	}
	return refs
}

func (m *Manager) FileSymbols(ctx context.Context, fileID string) (SymbolResponse, error) {
	if m.intelStore == nil {
		return SymbolResponse{}, ErrSearch
	}
	m.mu.RLock()
	snapshot := m.active
	m.mu.RUnlock()
	if snapshot == nil {
		return SymbolResponse{}, ErrNoProject
	}
	node := snapshot.ByID[fileID]
	if node == nil || node.Type != "file" {
		return SymbolResponse{}, ErrNotFound
	}
	symbols, err := m.intelStore.SymbolsForFile(ctx, snapshot.Summary.ID, fileID)
	if err != nil {
		return SymbolResponse{}, err
	}
	if symbols == nil {
		symbols = []intel.Symbol{}
	}
	return SymbolResponse{FileID: node.ID, Path: node.Path, Language: node.Language, Symbols: symbols}, nil
}

func (m *Manager) SearchSymbols(ctx context.Context, query string, limit int) ([]intel.SymbolHit, error) {
	if m.intelStore == nil {
		return nil, ErrSearch
	}
	m.mu.RLock()
	snapshot := m.active
	m.mu.RUnlock()
	if snapshot == nil {
		return nil, ErrNoProject
	}
	hits, err := m.intelStore.SearchSymbols(ctx, snapshot.Summary.ID, query, limit)
	if err != nil {
		return nil, err
	}
	filtered := hits[:0]
	for _, hit := range hits {
		node := snapshot.ByID[hit.FileID]
		if node == nil || node.Path != hit.Path {
			continue
		}
		filtered = append(filtered, hit)
	}
	if filtered == nil {
		filtered = []intel.SymbolHit{}
	}
	return filtered, nil
}

func (m *Manager) FileDependencies(ctx context.Context, fileID string) (DependencyResponse, error) {
	if m.intelStore == nil {
		return DependencyResponse{}, ErrSearch
	}
	m.mu.RLock()
	snapshot := m.active
	m.mu.RUnlock()
	if snapshot == nil {
		return DependencyResponse{}, ErrNoProject
	}
	node := snapshot.ByID[fileID]
	if node == nil || node.Type != "file" {
		return DependencyResponse{}, ErrNotFound
	}
	entries, err := m.intelStore.ImportsForFileWithPath(ctx, snapshot.Summary.ID, fileID)
	if err != nil {
		return DependencyResponse{}, err
	}
	dependencies := intel.ResolveImports(m.fileRefs(snapshot), entries)
	return DependencyResponse{FileID: node.ID, Path: node.Path, Dependencies: dependencies}, nil
}

func (m *Manager) DependencyGraph(ctx context.Context, focus, direction string, depth int) (intel.DependencyGraph, error) {
	if m.intelStore == nil {
		return intel.DependencyGraph{}, ErrSearch
	}
	m.mu.RLock()
	snapshot := m.active
	m.mu.RUnlock()
	if snapshot == nil {
		return intel.DependencyGraph{}, ErrNoProject
	}
	if focus != "" {
		if !strings.HasPrefix(focus, "f_") {
			// Accept a project-relative path as an alternative to a file ID.
			node := snapshot.ByPath[strings.TrimPrefix(focus, "./")]
			if node == nil || node.Type != "file" {
				return intel.DependencyGraph{}, ErrNotFound
			}
			focus = node.ID
		}
		if snapshot.ByID[focus] == nil {
			return intel.DependencyGraph{}, ErrNotFound
		}
	}
	entries, err := m.intelStore.AllImports(ctx, snapshot.Summary.ID)
	if err != nil {
		return intel.DependencyGraph{}, err
	}
	return intel.BuildGraph(m.fileRefs(snapshot), entries, focus, direction, depth), nil
}

// bumpIntelEpoch invalidates the relations cache after an asynchronous index
// batch. It is called without holding the manager lock.
func (m *Manager) bumpIntelEpoch() {
	m.mu.Lock()
	m.intelEpoch++
	m.mu.Unlock()
}

// relationFiles snapshots the file/folder metadata the relations builder
// needs. The manager lock is released before imports are read or resolved.
func (m *Manager) relationFiles(snapshot *Snapshot) ([]intel.RelationFile, []intel.RelationFolder) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	files := make([]intel.RelationFile, 0, len(snapshot.Nodes))
	folders := make([]intel.RelationFolder, 0, len(snapshot.Nodes))
	for _, node := range snapshot.Nodes {
		switch node.Type {
		case "folder":
			folders = append(folders, intel.RelationFolder{
				ID: node.ID, Path: node.Path, Name: node.Name, Depth: node.Depth,
			})
		case "file":
			folderID, folderPath := "", ""
			if parent := snapshot.ByID[node.ParentID]; parent != nil && parent.Type == "folder" {
				folderID = parent.ID
				folderPath = parent.Path
			}
			files = append(files, intel.RelationFile{
				ID: node.ID, Path: node.Path, Name: node.Name,
				Language: node.Language, FolderID: folderID, FolderPath: folderPath,
			})
		}
	}
	return files, folders
}

func (m *Manager) relationIndex(ctx context.Context, snapshot *Snapshot) (*intel.RelationsIndex, error) {
	if m.intelStore == nil {
		return nil, ErrSearch
	}
	m.mu.RLock()
	revision := snapshot.Summary.Revision
	epoch := m.intelEpoch
	m.mu.RUnlock()
	key := fmt.Sprintf("%s:%d:%d", snapshot.Summary.ID, revision, epoch)
	m.relationsMu.Lock()
	if m.relationsCache != nil && m.relationsCache.key == key {
		cached := m.relationsCache.index
		m.relationsMu.Unlock()
		return cached, nil
	}
	m.relationsMu.Unlock()

	entries, err := m.intelStore.AllImports(ctx, snapshot.Summary.ID)
	if err != nil {
		return nil, err
	}
	files, folders := m.relationFiles(snapshot)
	index := intel.BuildRelations(files, folders, entries)
	m.relationsMu.Lock()
	m.relationsCache = &relationsCacheEntry{key: key, index: index}
	m.relationsMu.Unlock()
	return index, nil
}

// RelationsOverview returns the aggregated project relation graph.
func (m *Manager) RelationsOverview(ctx context.Context, granularity string, maxEdges int) (intel.RelationsGraph, error) {
	if granularity != "file" && granularity != "folder" {
		return intel.RelationsGraph{}, fmt.Errorf("%w: granularité invalide", ErrInvalid)
	}
	m.mu.RLock()
	snapshot := m.active
	m.mu.RUnlock()
	if snapshot == nil {
		return intel.RelationsGraph{}, ErrNoProject
	}
	index, err := m.relationIndex(ctx, snapshot)
	if err != nil {
		return intel.RelationsGraph{}, err
	}
	return intel.RelationsOverview(index, granularity, maxEdges), nil
}

// RelationsNeighborhood returns the focused file graph up to depth hops.
func (m *Manager) RelationsNeighborhood(ctx context.Context, focus, direction string, depth, maxEdges int) (intel.RelationsGraph, error) {
	m.mu.RLock()
	snapshot := m.active
	m.mu.RUnlock()
	if snapshot == nil {
		return intel.RelationsGraph{}, ErrNoProject
	}
	if focus == "" {
		return intel.RelationsGraph{}, fmt.Errorf("%w: focus obligatoire", ErrInvalid)
	}
	node := snapshot.ByID[focus]
	if node == nil {
		// Accept a project-relative path as a convenience for API clients.
		node = snapshot.ByPath[strings.TrimPrefix(focus, "./")]
	}
	if node == nil || node.Type != "file" {
		return intel.RelationsGraph{}, ErrNotFound
	}
	index, err := m.relationIndex(ctx, snapshot)
	if err != nil {
		return intel.RelationsGraph{}, err
	}
	return intel.RelationsNeighborhood(index, node.ID, direction, depth, maxEdges), nil
}
