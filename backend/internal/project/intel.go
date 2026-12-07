package project

import (
	"context"
	"strings"

	"github.com/codemap-dev/codemap/backend/internal/intel"
)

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
