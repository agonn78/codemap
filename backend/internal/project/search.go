package project

import (
	"sort"
	"strings"
)

type searchMatch struct {
	score int
	node  *Node
}

func (m *Manager) Search(query, ext string, offset, limit int) (*SearchResponse, error) {
	query = strings.TrimSpace(query)
	ext = strings.ToLower(strings.TrimSpace(ext))
	if ext != "" && !strings.HasPrefix(ext, ".") {
		ext = "." + ext
	}
	if query == "" {
		return &SearchResponse{Query: query, Ext: ext, Results: []Node{}}, nil
	}
	if len(query) > 256 {
		query = query[:256]
	}
	if offset < 0 {
		offset = 0
	}
	if limit <= 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}
	lowerQuery := strings.ToLower(query)

	m.mu.RLock()
	defer m.mu.RUnlock()
	if m.active == nil {
		return nil, ErrNoProject
	}

	matches := make([]searchMatch, 0, 32)
	for _, node := range m.active.Nodes {
		if node.Path == "" {
			continue
		}
		if ext != "" && (node.Type != "file" || node.Extension != ext) {
			continue
		}
		name := strings.ToLower(node.Name)
		pathValue := strings.ToLower(node.Path)
		score := -1
		switch {
		case name == lowerQuery:
			score = 0
		case strings.HasPrefix(name, lowerQuery):
			score = 2
		case strings.Contains(name, lowerQuery):
			score = 4
		case strings.Contains(pathValue, lowerQuery):
			score = 6
		}
		if score < 0 {
			continue
		}
		if node.Type == "folder" {
			score += 1
		}
		matches = append(matches, searchMatch{score: score, node: node})
	}
	sort.SliceStable(matches, func(i, j int) bool {
		a, b := matches[i], matches[j]
		if a.score != b.score {
			return a.score < b.score
		}
		if len(a.node.Path) != len(b.node.Path) {
			return len(a.node.Path) < len(b.node.Path)
		}
		return a.node.Path < b.node.Path
	})

	total := len(matches)
	if offset > total {
		offset = total
	}
	end := offset + limit
	if end > total {
		end = total
	}
	results := make([]Node, 0, end-offset)
	for _, match := range matches[offset:end] {
		results = append(results, copyNode(match.node))
	}
	return &SearchResponse{Query: query, Ext: ext, Total: total, Offset: offset, Limit: limit, Results: results}, nil
}

func copyNode(node *Node) Node {
	copied := *node
	if node.Stats != nil {
		stats := *node.Stats
		copied.Stats = &stats
	}
	return copied
}
