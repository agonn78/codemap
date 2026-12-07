package project

import (
	"context"
	"strings"

	"github.com/codemap-dev/codemap/backend/internal/search"
)

func (m *Manager) SearchContent(ctx context.Context, query string, options search.Options) (*ContentSearchResponse, error) {
	if m.searchIndex == nil {
		return nil, ErrSearch
	}
	query = strings.TrimSpace(query)
	if query == "" {
		return &ContentSearchResponse{Results: []ContentSearchHit{}}, nil
	}
	if len(query) > 256 {
		return nil, ErrInvalid
	}
	m.mu.RLock()
	snapshot := m.active
	m.mu.RUnlock()
	if snapshot == nil {
		return nil, ErrNoProject
	}
	result, err := m.searchIndex.Search(ctx, snapshot.Summary.ID, query, options)
	if err != nil {
		return nil, err
	}
	m.mu.RLock()
	active := m.active
	hits := make([]ContentSearchHit, 0, len(result.Results))
	if active != nil && active.Summary.ID == snapshot.Summary.ID {
		for _, hit := range result.Results {
			node := active.ByID[hit.FileID]
			if node == nil || node.Type != "file" {
				continue
			}
			hits = append(hits, ContentSearchHit{
				Node:      copyNode(node),
				Snippet:   hit.Snippet,
				Line:      hit.Line,
				LineCount: hit.LineCount,
				Score:     hit.Score,
			})
		}
	}
	status := m.searchIndex.Status(snapshot.Summary.ID)
	m.mu.RUnlock()
	return &ContentSearchResponse{
		Query:     query,
		Ext:       options.Ext,
		Language:  options.Language,
		Folder:    options.Folder,
		Regex:     options.Regex,
		Total:     result.Total,
		Offset:    options.Offset,
		Limit:     options.Limit,
		Truncated: result.Truncated,
		Status:    status,
		Results:   hits,
	}, nil
}

func (m *Manager) SearchStatus() search.Status {
	if m.searchIndex == nil {
		return search.Status{State: "unavailable"}
	}
	m.mu.RLock()
	snapshot := m.active
	m.mu.RUnlock()
	if snapshot == nil {
		return search.Status{State: "idle"}
	}
	return m.searchIndex.Status(snapshot.Summary.ID)
}

func (m *Manager) RebuildSearch(ctx context.Context) (search.Status, error) {
	if m.searchIndex == nil {
		return search.Status{}, ErrSearch
	}
	m.mu.RLock()
	snapshot := m.active
	m.mu.RUnlock()
	if snapshot == nil {
		return search.Status{}, ErrNoProject
	}
	if err := m.searchIndex.ClearProject(ctx, snapshot.Summary.ID); err != nil {
		return search.Status{}, err
	}
	status := search.Status{ProjectID: snapshot.Summary.ID, State: "indexing"}
	m.searchIndex.SetStatus(status)
	m.scheduleIndex(snapshot)
	return m.searchIndex.Status(snapshot.Summary.ID), nil
}
