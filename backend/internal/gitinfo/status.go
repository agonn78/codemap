package gitinfo

import (
	"bytes"
	"context"
	"fmt"
	"strings"
	"time"
)

// FileStatus is the semantic status of one path, derived from porcelain v2.
type FileStatus string

const (
	StatusModified    FileStatus = "modified"
	StatusAdded       FileStatus = "added"
	StatusDeleted     FileStatus = "deleted"
	StatusRenamed     FileStatus = "renamed"
	StatusCopied      FileStatus = "copied"
	StatusTypeChanged FileStatus = "typechanged"
	StatusUntracked   FileStatus = "untracked"
	StatusConflicted  FileStatus = "conflicted"
)

// File describes one changed path. Paths use forward slashes and are relative
// to the CodeMap project root; entries outside that root are filtered out.
type File struct {
	Path           string     `json:"path"`
	OldPath        string     `json:"oldPath,omitempty"`
	Status         FileStatus `json:"status"`
	Staged         bool       `json:"staged"`
	Unstaged       bool       `json:"unstaged"`
	IndexStatus    string     `json:"indexStatus,omitempty"`
	WorktreeStatus string     `json:"worktreeStatus,omitempty"`
}

// Repository is the read-only summary of the Git worktree.
type Repository struct {
	Available    bool   `json:"available"`
	Branch       string `json:"branch,omitempty"`
	Head         string `json:"head,omitempty"`
	Upstream     string `json:"upstream,omitempty"`
	Detached     bool   `json:"detached"`
	Shallow      bool   `json:"shallow"`
	Ahead        int    `json:"ahead"`
	Behind       int    `json:"behind"`
	Dirty        bool   `json:"dirty"`
	Subdirectory string `json:"subdirectory,omitempty"`
	UpdatedAt    string `json:"updatedAt,omitempty"`
}

// Snapshot is the `GET /api/v1/git/status` payload.
type Snapshot struct {
	Repository Repository `json:"repository"`
	Files      []File     `json:"files"`
	Total      int        `json:"total"`
	Truncated  bool       `json:"truncated"`
}

// Status runs `git status --porcelain=v2 -z --branch` and maps it to the
// project-relative representation. A directory outside any worktree returns
// Available=false without an error.
func (s *Service) Status(ctx context.Context) (*Snapshot, error) {
	repository, err := s.resolve(ctx)
	if err != nil {
		return nil, err
	}
	updatedAt := time.Now().UTC().Format(time.RFC3339)
	if repository == nil {
		return &Snapshot{
			Repository: Repository{Available: false, UpdatedAt: updatedAt},
			Files:      []File{},
		}, nil
	}
	output := &limitedBuffer{limit: maxCommandOutput}
	if runErr := s.runTo(ctx, repository.topLevel, s.timeout, output,
		"status", "--porcelain=v2", "-z", "--branch", "--untracked-files=all", "--renames"); runErr != nil {
		return nil, fmt.Errorf("git status: %w", runErr)
	}
	files, info, truncated := parseStatus(output.Bytes(), repository.prefix, s.maxStatusFiles)
	info.Available = true
	info.Shallow = repository.shallow
	info.Dirty = len(files) > 0
	info.Subdirectory = repository.prefix
	info.UpdatedAt = updatedAt
	return &Snapshot{
		Repository: info,
		Files:      files,
		Total:      len(files),
		Truncated:  truncated || output.Truncated(),
	}, nil
}

// parseStatus converts NUL-separated porcelain v2 records. When prefix is not
// empty, paths are made relative to the CodeMap root and everything outside it
// is dropped.
func parseStatus(data []byte, prefix string, maxFiles int) ([]File, Repository, bool) {
	files := make([]File, 0, 16)
	info := Repository{}
	truncated := false
	records := bytes.Split(data, []byte{0})
	for index := 0; index < len(records); index++ {
		record := records[index]
		if len(record) == 0 {
			continue
		}
		switch record[0] {
		case '#':
			parseStatusHeader(record, &info)
		case '1':
			fields := bytes.SplitN(record, []byte{' '}, 9)
			if len(fields) < 9 {
				continue
			}
			file, ok := statusFile(fields[1], fields[8], nil, prefix)
			if !ok {
				continue
			}
			if len(files) >= maxFiles {
				truncated = true
				continue
			}
			files = append(files, file)
		case '2':
			fields := bytes.SplitN(record, []byte{' '}, 10)
			if len(fields) < 10 {
				continue
			}
			var oldPath []byte
			if index+1 < len(records) {
				oldPath = records[index+1]
				index++
			}
			file, ok := statusFile(fields[1], fields[9], oldPath, prefix)
			if !ok {
				continue
			}
			if len(files) >= maxFiles {
				truncated = true
				continue
			}
			files = append(files, file)
		case 'u':
			fields := bytes.SplitN(record, []byte{' '}, 11)
			if len(fields) < 11 {
				continue
			}
			path, ok := projectPath(string(fields[10]), prefix)
			if !ok {
				continue
			}
			if len(files) >= maxFiles {
				truncated = true
				continue
			}
			codes := string(fields[1])
			files = append(files, File{
				Path:           path,
				Status:         StatusConflicted,
				Staged:         true,
				Unstaged:       true,
				IndexStatus:    statusCode(codes, 0),
				WorktreeStatus: statusCode(codes, 1),
			})
		case '?':
			path, ok := projectPath(string(record[2:]), prefix)
			if !ok {
				continue
			}
			if len(files) >= maxFiles {
				truncated = true
				continue
			}
			files = append(files, File{
				Path:           path,
				Status:         StatusUntracked,
				Unstaged:       true,
				WorktreeStatus: "?",
			})
		case '!':
			// Ignored paths are intentionally not part of the map.
		}
	}
	return files, info, truncated
}

func statusFile(codesField, pathField, oldPathField []byte, prefix string) (File, bool) {
	path, ok := projectPath(string(pathField), prefix)
	if !ok {
		return File{}, false
	}
	codes := string(codesField)
	if len(codes) < 2 {
		return File{}, false
	}
	indexCode := codes[0]
	worktreeCode := codes[1]
	file := File{
		Path:           path,
		IndexStatus:    string(indexCode),
		WorktreeStatus: string(worktreeCode),
		Staged:         indexCode != '.' && indexCode != ' ',
		Unstaged:       worktreeCode != '.' && worktreeCode != ' ',
	}
	if indexCode == 'U' || worktreeCode == 'U' {
		file.Status = StatusConflicted
		file.Staged = true
		file.Unstaged = true
	} else if indexCode == 'R' || worktreeCode == 'R' {
		file.Status = StatusRenamed
	} else if indexCode == 'C' || worktreeCode == 'C' {
		file.Status = StatusCopied
	} else if worktreeCode != '.' && worktreeCode != ' ' {
		file.Status = codeStatus(worktreeCode)
	} else {
		file.Status = codeStatus(indexCode)
	}
	if oldPathField != nil {
		if oldPath, oldOK := projectPath(string(oldPathField), prefix); oldOK {
			file.OldPath = oldPath
		}
	}
	return file, true
}

func codeStatus(code byte) FileStatus {
	switch code {
	case 'A':
		return StatusAdded
	case 'D':
		return StatusDeleted
	case 'R':
		return StatusRenamed
	case 'C':
		return StatusCopied
	case 'T':
		return StatusTypeChanged
	case 'U':
		return StatusConflicted
	case 'M':
		return StatusModified
	default:
		return StatusModified
	}
}

func statusCode(codes string, index int) string {
	if index < len(codes) {
		return string(codes[index])
	}
	return ""
}

func parseStatusHeader(record []byte, info *Repository) {
	line := string(record[2:])
	switch {
	case strings.HasPrefix(line, "branch.oid "):
		oid := strings.TrimSpace(strings.TrimPrefix(line, "branch.oid "))
		if oid != "" && oid != "(initial)" {
			info.Head = oid
			if len(info.Head) > 12 {
				info.Head = info.Head[:12]
			}
		}
	case strings.HasPrefix(line, "branch.head "):
		head := strings.TrimSpace(strings.TrimPrefix(line, "branch.head "))
		if head == "(detached)" {
			info.Detached = true
			info.Branch = ""
			return
		}
		info.Branch = head
	case strings.HasPrefix(line, "branch.upstream "):
		info.Upstream = strings.TrimSpace(strings.TrimPrefix(line, "branch.upstream "))
	case strings.HasPrefix(line, "branch.ab "):
		fields := strings.Fields(line)
		if len(fields) == 3 {
			info.Ahead = parsePositiveInt(fields[1])
			info.Behind = parsePositiveInt(fields[2])
		}
	}
}

// projectPath rebases a worktree-relative path onto the CodeMap root.
func projectPath(worktreePath, prefix string) (string, bool) {
	worktreePath = strings.TrimSuffix(worktreePath, "/")
	if worktreePath == "" {
		return "", false
	}
	if prefix == "" {
		return worktreePath, true
	}
	if worktreePath == prefix {
		return "", false
	}
	if !strings.HasPrefix(worktreePath, prefix+"/") {
		return "", false
	}
	return strings.TrimPrefix(worktreePath, prefix+"/"), true
}
