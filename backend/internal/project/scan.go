package project

import (
	"context"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const maxWarnings = 40

type scanner struct {
	options    ScanOptions
	projectID  string
	rootInfo   os.FileInfo
	nodes      map[string]*Node
	byID       map[string]*Node
	root       *Node
	warnings   []string
	warningCnt int
	truncated  bool
}

func Scan(ctx context.Context, options ScanOptions) (*ScanResult, error) {
	started := time.Now()
	root, err := CanonicalRoot(options.Root)
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(root)
	if err != nil {
		return nil, fmt.Errorf("%w: dossier racine inaccessible", ErrNotFound)
	}
	projectID := ProjectIDForRoot(root)
	rootName := displayRootName(root)
	rootNode := &Node{
		ID:         NodeID(projectID, "folder", ""),
		Type:       "folder",
		Name:       rootName,
		Path:       "",
		Depth:      0,
		ModifiedAt: info.ModTime().UTC().Format(time.RFC3339),
		MTimeNS:    info.ModTime().UnixNano(),
	}
	s := &scanner{
		options:   options,
		projectID: projectID,
		rootInfo:  info,
		nodes:     map[string]*Node{"": rootNode},
		byID:      map[string]*Node{rootNode.ID: rootNode},
		root:      rootNode,
	}

	walkErr := filepath.WalkDir(root, func(current string, entry os.DirEntry, walkErr error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if walkErr != nil {
			s.warn("accès impossible: " + relativeOrName(root, current))
			if entry != nil && entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if current == root {
			return nil
		}
		relative, err := filepath.Rel(root, current)
		if err != nil {
			s.warn("chemin relatif impossible")
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		relative = filepath.ToSlash(relative)
		isDir := entry.IsDir()
		if options.Exclusions != nil && options.Exclusions.Excluded(relative, isDir) {
			if isDir {
				return filepath.SkipDir
			}
			return nil
		}
		if entry.Type()&os.ModeSymlink != 0 {
			return nil
		}
		info, err := entry.Info()
		if err != nil {
			s.warn("métadonnées illisibles: " + relative)
			if isDir {
				return filepath.SkipDir
			}
			return nil
		}
		if info.Mode()&os.ModeSymlink != 0 {
			s.warn("lien symbolique ignoré: " + relative)
			return nil
		}
		if isDir {
			depth := strings.Count(relative, "/") + 1
			if depth > options.MaxDepth {
				s.truncated = true
				return filepath.SkipDir
			}
			if len(s.nodes)+1 > options.MaxNodes {
				s.truncated = true
				s.warn("limite du nombre d'éléments atteinte")
				return filepath.SkipAll
			}
			parentPath := parentRelative(relative)
			parent := s.nodes[parentPath]
			if parent == nil || parent.Type != "folder" {
				return nil
			}
			node := &Node{
				ID:         NodeID(projectID, "folder", relative),
				Type:       "folder",
				Name:       path.Base(relative),
				Path:       relative,
				ParentID:   parent.ID,
				Depth:      depth,
				ModifiedAt: info.ModTime().UTC().Format(time.RFC3339),
				MTimeNS:    info.ModTime().UnixNano(),
			}
			s.nodes[relative] = node
			s.byID[node.ID] = node
			parent.childFolderIDs = append(parent.childFolderIDs, node.ID)
			return nil
		}
		if !info.Mode().IsRegular() {
			return nil
		}
		if len(s.nodes)+1 > options.MaxNodes {
			s.truncated = true
			s.warn("limite du nombre d'éléments atteinte")
			return filepath.SkipAll
		}
		parentPath := parentRelative(relative)
		parent := s.nodes[parentPath]
		if parent == nil || parent.Type != "folder" {
			return nil
		}
		fileType := DescribeFile(info.Name())
		node := &Node{
			ID:         NodeID(projectID, "file", relative),
			Type:       "file",
			Name:       info.Name(),
			Path:       relative,
			ParentID:   parent.ID,
			Depth:      strings.Count(relative, "/") + 1,
			Extension:  ExtensionOf(info.Name()),
			Kind:       fileType.Kind,
			Language:   fileType.Language,
			Size:       info.Size(),
			ModifiedAt: info.ModTime().UTC().Format(time.RFC3339),
			MTimeNS:    info.ModTime().UnixNano(),
		}
		s.nodes[relative] = node
		s.byID[node.ID] = node
		parent.childFileIDs = append(parent.childFileIDs, node.ID)
		return nil
	})
	if walkErr != nil && walkErr != filepath.SkipAll && walkErr != context.Canceled {
		return nil, fmt.Errorf("scan du projet: %w", walkErr)
	}
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}

	s.sortChildren()
	stats := s.computeStats(s.root)
	flat := make([]*Node, 0, len(s.nodes))
	s.flatten(s.root, &flat)
	if s.warningCnt > len(s.warnings) {
		s.warn(fmt.Sprintf("%d avertissements supplémentaires", s.warningCnt-len(s.warnings)))
	}

	result := &ScanResult{
		ProjectID:  projectID,
		Name:       rootName,
		Root:       root,
		Nodes:      flat,
		ByID:       make(map[string]*Node, len(flat)),
		ByPath:     make(map[string]*Node, len(flat)),
		Files:      stats.Files,
		Folders:    stats.Folders + 1,
		TotalBytes: stats.TotalBytes,
		MaxDepth:   s.maxDepth(),
		Truncated:  s.truncated,
		Warnings:   s.warnings,
		Duration:   time.Since(started),
	}
	for _, node := range flat {
		result.ByID[node.ID] = node
		result.ByPath[node.Path] = node
	}
	return result, nil
}

func (s *scanner) warn(message string) {
	s.warningCnt++
	if len(s.warnings) < maxWarnings {
		s.warnings = append(s.warnings, message)
	}
}

func (s *scanner) sortChildren() {
	for _, node := range s.nodes {
		if node.Type != "folder" {
			continue
		}
		sort.SliceStable(node.childFolderIDs, func(i, j int) bool {
			a, b := s.nodesByID(node.childFolderIDs[i]), s.nodesByID(node.childFolderIDs[j])
			return lessNode(a, b)
		})
		sort.SliceStable(node.childFileIDs, func(i, j int) bool {
			a, b := s.nodesByID(node.childFileIDs[i]), s.nodesByID(node.childFileIDs[j])
			return lessNode(a, b)
		})
	}
}

func (s *scanner) nodesByID(id string) *Node {
	return s.byID[id]
}

func lessNode(a, b *Node) bool {
	if a == nil || b == nil {
		return a != nil
	}
	lowerA, lowerB := strings.ToLower(a.Name), strings.ToLower(b.Name)
	if lowerA != lowerB {
		return lowerA < lowerB
	}
	return a.Name < b.Name
}

func (s *scanner) computeStats(node *Node) Stats {
	if node.Type == "file" {
		return Stats{Files: 1, TotalBytes: node.Size}
	}
	stats := Stats{}
	for _, folderID := range node.childFolderIDs {
		child := s.nodesByID(folderID)
		if child == nil {
			continue
		}
		childStats := s.computeStats(child)
		stats.Folders += 1 + childStats.Folders
		stats.Files += childStats.Files
		stats.TotalBytes += childStats.TotalBytes
	}
	for _, fileID := range node.childFileIDs {
		child := s.nodesByID(fileID)
		if child == nil {
			continue
		}
		stats.Files++
		stats.TotalBytes += child.Size
	}
	node.Stats = &stats
	return stats
}

func (s *scanner) flatten(node *Node, out *[]*Node) {
	*out = append(*out, node)
	for _, folderID := range node.childFolderIDs {
		child := s.nodesByID(folderID)
		if child != nil {
			s.flatten(child, out)
		}
	}
	for _, fileID := range node.childFileIDs {
		child := s.nodesByID(fileID)
		if child != nil {
			*out = append(*out, child)
		}
	}
}

func (s *scanner) maxDepth() int {
	max := 0
	for _, node := range s.nodes {
		if node.Depth > max {
			max = node.Depth
		}
	}
	return max
}

func parentRelative(relative string) string {
	parent := path.Dir(relative)
	if parent == "." {
		return ""
	}
	return parent
}

func displayRootName(root string) string {
	cleaned := filepath.Clean(root)
	base := filepath.Base(cleaned)
	if base == "." || base == string(filepath.Separator) || base == "" {
		volume := filepath.VolumeName(cleaned)
		if volume != "" {
			return volume
		}
		return "Racine"
	}
	return base
}

func relativeOrName(root, current string) string {
	if relative, err := filepath.Rel(root, current); err == nil {
		return filepath.ToSlash(relative)
	}
	return filepath.Base(current)
}
