package project

import (
	"errors"
	"time"

	"github.com/codemap-dev/codemap/backend/internal/search"
)

var (
	ErrNoProject   = errors.New("no active project")
	ErrNotFound    = errors.New("not found")
	ErrForbidden   = errors.New("forbidden")
	ErrInvalid     = errors.New("invalid request")
	ErrSearch      = errors.New("content search unavailable")
	ErrTooLarge    = errors.New("file too large")
	ErrToken       = errors.New("invalid or expired token")
	ErrScanning    = errors.New("scan already in progress")
	ErrUnsupported = errors.New("operation unsupported on this platform")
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
	MTimeNS    int64  `json:"-"`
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

type ContentSearchHit struct {
	Node      Node    `json:"file"`
	Snippet   string  `json:"snippet"`
	Line      int     `json:"line"`
	LineCount int     `json:"lineCount"`
	Score     float64 `json:"score"`
}

type ContentSearchResponse struct {
	Query     string             `json:"query"`
	Ext       string             `json:"ext"`
	Language  string             `json:"language"`
	Folder    string             `json:"folder"`
	Regex     bool               `json:"regex"`
	Total     int                `json:"total"`
	Offset    int                `json:"offset"`
	Limit     int                `json:"limit"`
	Truncated bool               `json:"truncated"`
	Status    search.Status      `json:"index"`
	Results   []ContentSearchHit `json:"results"`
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
