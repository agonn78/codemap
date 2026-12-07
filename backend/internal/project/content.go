package project

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"time"
	"unicode/utf8"
)

func (m *Manager) Content(ctx context.Context, id string, offset, limit int64) (*ContentResponse, error) {
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if offset < 0 {
		return nil, ErrInvalid
	}
	if limit <= 0 {
		limit = m.opts.ContentChunkBytes
	}
	if limit > m.opts.ContentChunkBytes {
		limit = m.opts.ContentChunkBytes
	}

	m.mu.RLock()
	defer m.mu.RUnlock()
	if m.active == nil {
		return nil, ErrNoProject
	}
	node := m.active.ByID[id]
	if node == nil || node.Type != "file" {
		return nil, ErrNotFound
	}
	absolute, err := SecureResolve(m.active.Summary.Root, node.Path)
	if err != nil {
		return nil, err
	}
	info, err := os.Lstat(absolute)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, ErrNotFound
		}
		return nil, ErrForbidden
	}
	if !info.Mode().IsRegular() {
		return nil, ErrForbidden
	}
	fileNode := copyNode(node)
	fileNode.Size = info.Size()
	fileNode.ModifiedAt = info.ModTime().UTC().Format(time.RFC3339)
	size := info.Size()

	if IsKnownBinary(node.Name) {
		return &ContentResponse{
			File:     fileNode,
			Encoding: "binary",
			Binary:   true,
			Size:     size,
			Message:  "Fichier binaire : contenu non affiché.",
			Offset:   offset,
		}, nil
	}
	if offset >= size {
		return &ContentResponse{
			File:      fileNode,
			Encoding:  "utf-8",
			Size:      size,
			Offset:    offset,
			BytesRead: 0,
			Message:   "Fin du fichier.",
		}, nil
	}

	readLength := limit
	if size-offset < readLength {
		readLength = size - offset
	}
	data := make([]byte, readLength)
	file, err := os.Open(absolute)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, ErrNotFound
		}
		return nil, ErrForbidden
	}
	defer file.Close()
	openedInfo, err := file.Stat()
	if err != nil || !os.SameFile(info, openedInfo) {
		return nil, fmt.Errorf("%w: le fichier a changé pendant la lecture", ErrForbidden)
	}
	read, readErr := file.ReadAt(data, offset)
	if readErr != nil && !errors.Is(readErr, io.EOF) {
		return nil, fmt.Errorf("%w: lecture impossible", ErrForbidden)
	}
	data = data[:read]
	truncated := offset+int64(read) < size

	if encodingBinary(data) {
		return &ContentResponse{
			File:      fileNode,
			Encoding:  "binary",
			Binary:    true,
			Size:      size,
			Offset:    offset,
			BytesRead: 0,
			Truncated: truncated,
			Message:   "Fichier binaire ou encodage non UTF-8 : contenu non affiché.",
		}, nil
	}
	text, valid := textPrefix(data, truncated)
	if !valid {
		return &ContentResponse{
			File:      fileNode,
			Encoding:  "binary",
			Binary:    true,
			Size:      size,
			Offset:    offset,
			BytesRead: 0,
			Truncated: truncated,
			Message:   "Contenu non UTF-8 : affichage refusé.",
		}, nil
	}
	consumed := int64(len(text))
	if offset == 0 && len(text) >= 3 && text[0] == 0xEF && text[1] == 0xBB && text[2] == 0xBF {
		text = text[3:]
	}
	truncated = offset+consumed < size
	content := string(text)
	lineCount := 0
	if content != "" {
		lineCount = strings.Count(content, "\n") + 1
	}
	response := &ContentResponse{
		File:      fileNode,
		Content:   content,
		Encoding:  "utf-8",
		LineCount: lineCount,
		Binary:    false,
		Truncated: truncated,
		Offset:    offset,
		BytesRead: int(consumed),
		Size:      size,
	}
	if truncated {
		next := offset + consumed
		response.NextOffset = &next
		response.Message = "Aperçu limité : utilisez Charger la suite pour poursuivre."
	}
	return response, nil
}

func encodingBinary(data []byte) bool {
	if len(data) >= 2 {
		if (data[0] == 0xFF && data[1] == 0xFE) || (data[0] == 0xFE && data[1] == 0xFF) {
			return true
		}
	}
	for _, value := range data {
		if value == 0 {
			return true
		}
	}
	return false
}

func textPrefix(data []byte, truncated bool) ([]byte, bool) {
	if utf8.Valid(data) {
		return data, true
	}
	if !truncated {
		return nil, false
	}
	for trim := 1; trim <= 3 && len(data) > trim; trim++ {
		candidate := data[:len(data)-trim]
		if utf8.Valid(candidate) {
			return candidate, true
		}
	}
	return nil, false
}
