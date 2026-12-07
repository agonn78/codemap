package project

import (
	"context"
	"errors"
	"io"
	"os"
)

// Batch content limits protect both the snapshot lock hold time and the wire
// size when the map asks for the first lines of many visible files.
const (
	BatchContentMaxFiles = 40
	BatchContentMaxLines = 400
	batchItemMaxBytes    = 96 * 1024
	batchTotalMaxBytes   = 1536 * 1024
)

// BatchContentRequest asks for the first lines of several files at once.
type BatchContentRequest struct {
	IDs      []string `json:"ids"`
	MaxLines int      `json:"maxLines,omitempty"`
}

// BatchContentItem is one file preview. Per-file failures are reported in
// Error instead of failing the whole batch, because the map may still reference
// a file that was just deleted.
type BatchContentItem struct {
	ID        string `json:"id"`
	Path      string `json:"path"`
	Language  string `json:"language,omitempty"`
	Content   string `json:"content"`
	Encoding  string `json:"encoding"`
	Binary    bool   `json:"binary"`
	Truncated bool   `json:"truncated"`
	Size      int64  `json:"size"`
	Lines     int    `json:"lines"`
	Error     string `json:"error,omitempty"`
}

type contentTarget struct {
	id, path, name, language string
	size                     int64
}

// BatchContent returns capped previews without holding the manager lock while
// reading files, so snapshot swaps and refreshes stay responsive.
func (m *Manager) BatchContent(ctx context.Context, ids []string, maxLines int) ([]BatchContentItem, error) {
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if len(ids) == 0 || len(ids) > BatchContentMaxFiles {
		return nil, ErrInvalid
	}
	if maxLines <= 0 {
		maxLines = 40
	}
	if maxLines > BatchContentMaxLines {
		maxLines = BatchContentMaxLines
	}

	m.mu.RLock()
	if m.active == nil {
		m.mu.RUnlock()
		return nil, ErrNoProject
	}
	root := m.active.Summary.Root
	seen := make(map[string]struct{}, len(ids))
	targets := make([]contentTarget, 0, len(ids))
	for _, id := range ids {
		if id == "" {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		node := m.active.ByID[id]
		if node == nil || node.Type != "file" {
			targets = append(targets, contentTarget{id: id})
			continue
		}
		targets = append(targets, contentTarget{
			id: node.ID, path: node.Path, name: node.Name,
			language: node.Language, size: node.Size,
		})
	}
	m.mu.RUnlock()

	items := make([]BatchContentItem, 0, len(targets))
	var budget int64 = batchTotalMaxBytes
	for _, target := range targets {
		item := BatchContentItem{ID: target.id, Path: target.path, Language: target.language}
		if target.path == "" {
			item.Error = "not_found"
			items = append(items, item)
			continue
		}
		if budget <= 0 {
			item.Error = "budget"
			items = append(items, item)
			continue
		}
		if IsKnownBinary(target.name) || target.size == 0 {
			item.Encoding = "binary"
			item.Binary = target.size != 0
			if target.size == 0 {
				item.Encoding = "utf-8"
			}
			items = append(items, item)
			continue
		}
		limit := int64(batchItemMaxBytes)
		if limit > budget {
			limit = budget
		}
		if limit > target.size {
			limit = target.size
		}
		text, size, truncated, binary, err := readTextPreview(ctx, root, target.path, limit, maxLines)
		if err != nil {
			item.Error = errorCode(err)
			items = append(items, item)
			continue
		}
		item.Size = size
		if binary {
			item.Encoding = "binary"
			item.Binary = true
			items = append(items, item)
			continue
		}
		item.Encoding = "utf-8"
		item.Content = text
		item.Lines = lineCount(text)
		item.Truncated = truncated || size > int64(len(text)) || target.size > limit
		budget -= int64(len(text))
		items = append(items, item)
	}
	return items, nil
}

func readTextPreview(ctx context.Context, root, relative string, limit int64, maxLines int) (string, int64, bool, bool, error) {
	absolute, err := SecureResolve(root, relative)
	if err != nil {
		return "", 0, false, false, err
	}
	info, err := os.Lstat(absolute)
	if err != nil {
		if os.IsNotExist(err) {
			return "", 0, false, false, ErrNotFound
		}
		return "", 0, false, false, ErrForbidden
	}
	if !info.Mode().IsRegular() {
		return "", 0, false, false, ErrForbidden
	}
	size := info.Size()
	file, err := os.Open(absolute)
	if err != nil {
		if os.IsNotExist(err) {
			return "", 0, false, false, ErrNotFound
		}
		return "", 0, false, false, ErrForbidden
	}
	defer file.Close()
	openedInfo, err := file.Stat()
	if err != nil || !os.SameFile(info, openedInfo) {
		return "", 0, false, false, ErrForbidden
	}
	if limit <= 0 {
		limit = batchItemMaxBytes
	}
	if limit > size {
		limit = size
	}
	data := make([]byte, limit)
	read, readErr := file.ReadAt(data, 0)
	if readErr != nil && readErr != io.EOF {
		return "", 0, false, false, ErrForbidden
	}
	data = data[:read]
	if ctx.Err() != nil {
		return "", 0, false, false, ctx.Err()
	}
	if encodingBinary(data) {
		return "", size, false, true, nil
	}
	truncated := int64(read) < size
	text, valid := textPrefix(data, truncated)
	if !valid {
		return "", size, false, true, nil
	}
	if len(text) >= 3 && text[0] == 0xEF && text[1] == 0xBB && text[2] == 0xBF {
		text = text[3:]
	}
	content := cutLines(string(text), maxLines)
	return content, size, truncated || len(content) < len(text), false, nil
}

func cutLines(content string, maxLines int) string {
	if maxLines <= 0 {
		return content
	}
	count := 0
	for index := 0; index < len(content); index++ {
		if content[index] != '\n' {
			continue
		}
		count++
		if count >= maxLines {
			return content[:index]
		}
	}
	return content
}

func errorCode(err error) string {
	switch {
	case errors.Is(err, ErrNotFound):
		return "not_found"
	case errors.Is(err, ErrForbidden):
		return "forbidden"
	case errors.Is(err, ErrNoProject):
		return "no_project"
	default:
		return "unavailable"
	}
}
