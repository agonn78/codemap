package project

import (
	"errors"
	"time"
)

var (
	ErrNoProject = errors.New("no active project")
	ErrNotFound  = errors.New("not found")
	ErrForbidden = errors.New("forbidden")
	ErrInvalid   = errors.New("invalid request")
	ErrTooLarge  = errors.New("file too large")
	ErrToken     = errors.New("invalid or expired token")
	ErrScanning  = errors.New("scan already in progress")
)

type Stats struct {
	Folders    int   `json:"folders"`
	Files      int   `json:"files"`
	TotalBytes int64 `json:"totalBytes"`
}

type Node struct {
	ID         string `json:"id"`
	Type       string `json:"type"`
	Name       string `json:"name"`
	Path       string `json:"path"`
	ParentID   string `json:"parentId,omitempty"`
	Depth      int    `json:"depth"`
	Extension  string `json:"extension,omitempty"`
	Kind       Kind   `json:"kind,omitempty"`
	Language   string `json:"language,omitempty"`
	Size       int64  `json:"size"`
	ModifiedAt string `json:"modifiedAt,omitempty"`
	Stats      *Stats `json:"stats,omitempty"`

	childFolderIDs []string
	childFileIDs   []string
}

type ProjectSummary struct {
	ID         string   `json:"id"`
	Name       string   `json:"name"`
	Root       string   `json:"root"`
	Files      int      `json:"files"`
	Folders    int      `json:"folders"`
	TotalBytes int64    `json:"totalBytes"`
	MaxDepth   int      `json:"maxDepth"`
	Exclusions []string `json:"exclusions"`
	Truncated  bool     `json:"truncated"`
	Warnings   []string `json:"warnings,omitempty"`
	ScanMs     float64  `json:"scanMs"`
	Revision   uint64   `json:"revision"`
	OpenedAt   string   `json:"openedAt"`
}

type ProjectRef struct {
	ID           string   `json:"id"`
	Name         string   `json:"name"`
	Root         string   `json:"root"`
	LastOpenedAt string   `json:"lastOpenedAt"`
	Exclusions   []string `json:"exclusions"`
}

type ProjectsResponse struct {
	Active   *ProjectSummary `json:"active"`
	Projects []ProjectRef    `json:"projects"`
}

type TreePage struct {
	Project  ProjectSummary `json:"project"`
	Revision uint64         `json:"revision"`
	Total    int            `json:"total"`
	Offset   int            `json:"offset"`
	Limit    int            `json:"limit"`
	Nodes    []Node         `json:"nodes"`
}

type ContentResponse struct {
	File       Node   `json:"file"`
	Content    string `json:"content"`
	Encoding   string `json:"encoding"`
	LineCount  int    `json:"lineCount"`
	Binary     bool   `json:"binary"`
	Truncated  bool   `json:"truncated"`
	Offset     int64  `json:"offset"`
	BytesRead  int    `json:"bytesRead"`
	Size       int64  `json:"size"`
	NextOffset *int64 `json:"nextOffset,omitempty"`
	Message    string `json:"message,omitempty"`
}

type SearchResponse struct {
	Query   string `json:"query"`
	Ext     string `json:"ext"`
	Total   int    `json:"total"`
	Offset  int    `json:"offset"`
	Limit   int    `json:"limit"`
	Results []Node `json:"results"`
}

type PickResult struct {
	Token     string `json:"token"`
	Name      string `json:"name"`
	Path      string `json:"path"`
	ExpiresAt string `json:"expiresAt"`
}

type ScanOptions struct {
	Root       string
	Exclusions *Exclusions
	MaxNodes   int
	MaxDepth   int
}

type ScanResult struct {
	ProjectID  string
	Name       string
	Root       string
	Nodes      []*Node
	ByID       map[string]*Node
	ByPath     map[string]*Node
	Files      int
	Folders    int
	TotalBytes int64
	MaxDepth   int
	Truncated  bool
	Warnings   []string
	Duration   time.Duration
}

type Snapshot struct {
	Summary ProjectSummary
	Nodes   []*Node
	ByID    map[string]*Node
	ByPath  map[string]*Node
}
