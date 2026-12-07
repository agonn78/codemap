package search

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	_ "modernc.org/sqlite"
)

var ErrInvalid = errors.New("invalid search query")

const (
	DefaultLimit      = 50
	MaxLimit          = 200
	MaxRegexPattern   = 256
	MaxRegexScanBytes = 64 << 20
)

type Document struct {
	ProjectID  string
	FileID     string
	Path       string
	Name       string
	Extension  string
	Language   string
	Size       int64
	ModifiedAt string
	MTimeNS    int64
	Content    string
	LineCount  int
}

type Options struct {
	Ext      string
	Language string
	Folder   string
	Limit    int
	Offset   int
	Regex    bool
}

type Hit struct {
	FileID     string  `json:"fileId"`
	Path       string  `json:"path"`
	Name       string  `json:"name"`
	Extension  string  `json:"extension"`
	Language   string  `json:"language"`
	Size       int64   `json:"size"`
	ModifiedAt string  `json:"modifiedAt"`
	Line       int     `json:"line"`
	LineCount  int     `json:"lineCount"`
	Snippet    string  `json:"snippet"`
	Score      float64 `json:"score"`
}

type Result struct {
	Total        int
	Results      []Hit
	Truncated    bool
	ScannedBytes int64
}

type Status struct {
	ProjectID  string `json:"projectId"`
	State      string `json:"state"`
	Indexed    int    `json:"indexed"`
	Total      int    `json:"total"`
	Skipped    int    `json:"skipped"`
	Bytes      int64  `json:"bytes"`
	StartedAt  string `json:"startedAt,omitempty"`
	FinishedAt string `json:"finishedAt,omitempty"`
	Current    string `json:"current,omitempty"`
	Error      string `json:"error,omitempty"`
	Truncated  bool   `json:"truncated"`
}

type Index struct {
	db     *sql.DB
	logger *slog.Logger
	mu     sync.RWMutex
	status map[string]Status
}

func New(db *sql.DB, logger *slog.Logger) (*Index, error) {
	if logger == nil {
		logger = slog.Default()
	}
	index := &Index{db: db, logger: logger, status: make(map[string]Status)}
	if err := index.migrate(); err != nil {
		return nil, err
	}
	return index, nil
}

// Open creates an isolated index database so content indexing never contends
// with preferences/health on the main store connection.
func Open(path string, logger *slog.Logger) (*Index, error) {
	if path != ":memory:" {
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			return nil, fmt.Errorf("create index directory: %w", err)
		}
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, fmt.Errorf("open search index: %w", err)
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if _, err := db.ExecContext(ctx, "PRAGMA busy_timeout = 5000"); err != nil {
		_ = db.Close()
		return nil, err
	}
	if path != ":memory:" {
		if _, err := db.ExecContext(ctx, "PRAGMA journal_mode = WAL"); err != nil {
			_ = db.Close()
			return nil, err
		}
		if _, err := db.ExecContext(ctx, "PRAGMA synchronous = NORMAL"); err != nil {
			_ = db.Close()
			return nil, err
		}
	}
	index, err := New(db, logger)
	if err != nil {
		_ = db.Close()
		return nil, err
	}
	return index, nil
}

func (i *Index) Close() error {
	return i.db.Close()
}

func (i *Index) DB() *sql.DB {
	return i.db
}

func (i *Index) migrate() error {
	statements := []string{
		`CREATE TABLE IF NOT EXISTS search_documents (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			project_id TEXT NOT NULL,
			file_id TEXT NOT NULL,
			path TEXT NOT NULL,
			name TEXT NOT NULL,
			extension TEXT NOT NULL,
			language TEXT NOT NULL,
			size INTEGER NOT NULL,
			modified_at TEXT NOT NULL,
			mtime_ns INTEGER NOT NULL DEFAULT 0,
			content_hash TEXT NOT NULL,
			line_count INTEGER NOT NULL,
			content TEXT NOT NULL,
			indexed_at TEXT NOT NULL,
			UNIQUE(project_id, file_id)
		)`,
		`CREATE INDEX IF NOT EXISTS search_documents_project ON search_documents(project_id, path)`,
		`CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(
			path,
			name,
			content,
			content='search_documents',
			content_rowid='id',
			tokenize='unicode61 remove_diacritics 2'
		)`,
		`CREATE TRIGGER IF NOT EXISTS search_documents_ai AFTER INSERT ON search_documents BEGIN
			INSERT INTO search_fts(rowid, path, name, content)
			VALUES (new.id, new.path, new.name, new.content);
		END`,
		`CREATE TRIGGER IF NOT EXISTS search_documents_ad AFTER DELETE ON search_documents BEGIN
			INSERT INTO search_fts(search_fts, rowid, path, name, content)
			VALUES ('delete', old.id, old.path, old.name, old.content);
		END`,
		`CREATE TRIGGER IF NOT EXISTS search_documents_au AFTER UPDATE ON search_documents BEGIN
			INSERT INTO search_fts(search_fts, rowid, path, name, content)
			VALUES ('delete', old.id, old.path, old.name, old.content);
			INSERT INTO search_fts(rowid, path, name, content)
			VALUES (new.id, new.path, new.name, new.content);
		END`,
	}
	i.mu.Lock()
	defer i.mu.Unlock()
	for _, statement := range statements {
		if _, err := i.db.Exec(statement); err != nil {
			return fmt.Errorf("initialize search index: %w", err)
		}
	}
	return nil
}

func (i *Index) Upsert(ctx context.Context, doc Document) error {
	lineCount := doc.LineCount
	if lineCount == 0 && doc.Content != "" {
		lineCount = strings.Count(doc.Content, "\n") + 1
	}
	hash := sha256.Sum256([]byte(doc.Content))
	now := time.Now().UTC().Format(time.RFC3339)
	_, err := i.db.ExecContext(ctx, `INSERT INTO search_documents
		(project_id, file_id, path, name, extension, language, size, modified_at, mtime_ns, content_hash, line_count, content, indexed_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(project_id, file_id) DO UPDATE SET
			path = excluded.path,
			name = excluded.name,
			extension = excluded.extension,
			language = excluded.language,
			size = excluded.size,
			modified_at = excluded.modified_at,
			mtime_ns = excluded.mtime_ns,
			content_hash = excluded.content_hash,
			line_count = excluded.line_count,
			content = excluded.content,
			indexed_at = excluded.indexed_at`,
		doc.ProjectID, doc.FileID, doc.Path, doc.Name, doc.Extension, doc.Language,
		doc.Size, doc.ModifiedAt, doc.MTimeNS, hex.EncodeToString(hash[:]), lineCount, doc.Content, now)
	if err != nil {
		return fmt.Errorf("upsert search document: %w", err)
	}
	return nil
}

func (i *Index) Delete(ctx context.Context, projectID, fileID string) error {
	_, err := i.db.ExecContext(ctx, "DELETE FROM search_documents WHERE project_id = ? AND file_id = ?", projectID, fileID)
	if err != nil {
		return fmt.Errorf("delete search document: %w", err)
	}
	return nil
}

func (i *Index) FileUpToDate(ctx context.Context, projectID, fileID string, size int64, mtimeNS int64) (bool, error) {
	var existingSize, existingMTime int64
	err := i.db.QueryRowContext(ctx, `SELECT size, mtime_ns FROM search_documents
		WHERE project_id = ? AND file_id = ?`, projectID, fileID).Scan(&existingSize, &existingMTime)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return existingSize == size && existingMTime == mtimeNS, nil
}

func (i *Index) UpsertBatch(ctx context.Context, docs []Document) error {
	if len(docs) == 0 {
		return nil
	}
	tx, err := i.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	stmt, err := tx.PrepareContext(ctx, `INSERT INTO search_documents
		(project_id, file_id, path, name, extension, language, size, modified_at, mtime_ns, content_hash, line_count, content, indexed_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(project_id, file_id) DO UPDATE SET
			path = excluded.path,
			name = excluded.name,
			extension = excluded.extension,
			language = excluded.language,
			size = excluded.size,
			modified_at = excluded.modified_at,
			mtime_ns = excluded.mtime_ns,
			content_hash = excluded.content_hash,
			line_count = excluded.line_count,
			content = excluded.content,
			indexed_at = excluded.indexed_at`)
	if err != nil {
		return err
	}
	defer stmt.Close()
	now := time.Now().UTC().Format(time.RFC3339)
	for _, doc := range docs {
		lineCount := doc.LineCount
		if lineCount == 0 && doc.Content != "" {
			lineCount = strings.Count(doc.Content, "\n") + 1
		}
		hash := sha256.Sum256([]byte(doc.Content))
		if _, err := stmt.ExecContext(ctx, doc.ProjectID, doc.FileID, doc.Path, doc.Name, doc.Extension,
			doc.Language, doc.Size, doc.ModifiedAt, doc.MTimeNS, hex.EncodeToString(hash[:]),
			lineCount, doc.Content, now); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (i *Index) Prune(ctx context.Context, projectID string, keep map[string]struct{}) (int, error) {
	rows, err := i.db.QueryContext(ctx, "SELECT file_id FROM search_documents WHERE project_id = ?", projectID)
	if err != nil {
		return 0, fmt.Errorf("list indexed files: %w", err)
	}
	var stale []string
	for rows.Next() {
		var fileID string
		if err := rows.Scan(&fileID); err != nil {
			rows.Close()
			return 0, err
		}
		if _, ok := keep[fileID]; !ok {
			stale = append(stale, fileID)
		}
	}
	if err := rows.Close(); err != nil {
		return 0, err
	}
	for _, fileID := range stale {
		if err := i.Delete(ctx, projectID, fileID); err != nil {
			return 0, err
		}
	}
	return len(stale), nil
}

func (i *Index) Count(ctx context.Context, projectID string) (int, error) {
	var count int
	err := i.db.QueryRowContext(ctx, "SELECT COUNT(*) FROM search_documents WHERE project_id = ?", projectID).Scan(&count)
	return count, err
}

func (i *Index) ClearProject(ctx context.Context, projectID string) error {
	_, err := i.db.ExecContext(ctx, "DELETE FROM search_documents WHERE project_id = ?", projectID)
	if err != nil {
		return fmt.Errorf("clear project index: %w", err)
	}
	return nil
}

func (i *Index) Search(ctx context.Context, projectID, query string, options Options) (*Result, error) {
	options = normalizeOptions(options)
	query = strings.TrimSpace(query)
	if query == "" {
		return &Result{Results: []Hit{}}, nil
	}
	if options.Regex {
		return i.searchRegex(ctx, projectID, query, options)
	}
	return i.searchTerms(ctx, projectID, query, options)
}

func normalizeOptions(options Options) Options {
	if options.Limit <= 0 {
		options.Limit = DefaultLimit
	}
	if options.Limit > MaxLimit {
		options.Limit = MaxLimit
	}
	if options.Offset < 0 {
		options.Offset = 0
	}
	options.Ext = normalizeExt(options.Ext)
	return options
}

func normalizeExt(ext string) string {
	ext = strings.ToLower(strings.TrimSpace(ext))
	if ext != "" && !strings.HasPrefix(ext, ".") {
		ext = "." + ext
	}
	return ext
}

func (i *Index) searchTerms(ctx context.Context, projectID, query string, options Options) (*Result, error) {
	match := ftsQuery(query)
	if match == "" {
		return &Result{Results: []Hit{}}, nil
	}
	first := firstToken(query)
	where := []string{"search_fts MATCH ?", "d.project_id = ?"}
	args := []any{match, projectID}
	appendFilters(&where, &args, options)

	countSQL := "SELECT COUNT(*) FROM search_fts JOIN search_documents d ON d.id = search_fts.rowid WHERE " + strings.Join(where, " AND ")
	var total int
	if err := i.db.QueryRowContext(ctx, countSQL, args...).Scan(&total); err != nil {
		return nil, fmt.Errorf("count content matches: %w", err)
	}

	lineExpr := "1"
	lineArgs := []any{}
	if first != "" {
		lineExpr = `CASE WHEN instr(lower(d.content), lower(?)) > 0 THEN
			1 + (length(substr(d.content, 1, instr(lower(d.content), lower(?)) - 1)) -
			length(replace(substr(d.content, 1, instr(lower(d.content), lower(?)) - 1), char(10), '')))
			ELSE 1 END`
		lineArgs = []any{first, first, first}
	}
	selectSQL := "SELECT d.file_id, d.path, d.name, d.extension, d.language, d.size, d.modified_at, " +
		lineExpr + " AS line, d.line_count, " +
		"snippet(search_fts, 2, '[[', ']]', '…', 18) AS snippet, " +
		"bm25(search_fts, 1.0, 4.0, 1.0) AS score " +
		"FROM search_fts JOIN search_documents d ON d.id = search_fts.rowid WHERE " +
		strings.Join(where, " AND ") + " ORDER BY score ASC LIMIT ? OFFSET ?"
	selectArgs := append(append([]any{}, lineArgs...), append(args, options.Limit, options.Offset)...)
	rows, err := i.db.QueryContext(ctx, selectSQL, selectArgs...)
	if err != nil {
		return nil, fmt.Errorf("content search: %w", err)
	}
	defer rows.Close()
	results := make([]Hit, 0, options.Limit)
	for rows.Next() {
		var hit Hit
		if err := rows.Scan(&hit.FileID, &hit.Path, &hit.Name, &hit.Extension, &hit.Language,
			&hit.Size, &hit.ModifiedAt, &hit.Line, &hit.LineCount, &hit.Snippet, &hit.Score); err != nil {
			return nil, err
		}
		results = append(results, hit)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return &Result{Total: total, Results: results}, nil
}

func (i *Index) searchRegex(ctx context.Context, projectID, pattern string, options Options) (*Result, error) {
	if len(pattern) > MaxRegexPattern {
		return nil, fmt.Errorf("regular expression too long (max %d)", MaxRegexPattern)
	}
	expression, err := regexp.Compile(pattern)
	if err != nil {
		return nil, fmt.Errorf("%w: invalid regular expression: %v", ErrInvalid, err)
	}
	where := []string{"d.project_id = ?"}
	args := []any{projectID}
	appendFilters(&where, &args, options)
	rows, err := i.db.QueryContext(ctx, "SELECT d.file_id, d.path, d.name, d.extension, d.language, d.size, d.modified_at, d.line_count, d.content FROM search_documents d WHERE "+strings.Join(where, " AND ")+" ORDER BY d.path", args...)
	if err != nil {
		return nil, fmt.Errorf("regex search: %w", err)
	}
	defer rows.Close()
	results := make([]Hit, 0, options.Limit)
	var scannedBytes int64
	truncated := false
	for rows.Next() {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		default:
		}
		var hit Hit
		var content string
		if err := rows.Scan(&hit.FileID, &hit.Path, &hit.Name, &hit.Extension, &hit.Language,
			&hit.Size, &hit.ModifiedAt, &hit.LineCount, &content); err != nil {
			return nil, err
		}
		scannedBytes += int64(len(content))
		location := expression.FindStringIndex(content)
		if location == nil {
			if scannedBytes >= MaxRegexScanBytes {
				truncated = true
				break
			}
			continue
		}
		start := location[0]
		line := 1 + strings.Count(content[:start], "\n")
		hit.Line = line
		hit.Snippet = makeSnippet(content, location[0], location[1])
		hit.Score = float64(start)
		results = append(results, hit)
		if len(results) >= options.Offset+options.Limit {
			break
		}
		if scannedBytes >= MaxRegexScanBytes {
			truncated = true
			break
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	total := len(results)
	if options.Offset > 0 && options.Offset < len(results) {
		results = results[options.Offset:]
	} else if options.Offset >= len(results) {
		results = nil
	}
	if len(results) > options.Limit {
		results = results[:options.Limit]
	}
	return &Result{Total: total, Results: results, Truncated: truncated, ScannedBytes: scannedBytes}, nil
}

func appendFilters(where *[]string, args *[]any, options Options) {
	if options.Ext != "" {
		*where = append(*where, "d.extension = ?")
		*args = append(*args, options.Ext)
	}
	if options.Language != "" {
		*where = append(*where, "d.language = ?")
		*args = append(*args, options.Language)
	}
	if options.Folder != "" {
		folder := strings.Trim(strings.ReplaceAll(options.Folder, "\\", "/"), "/")
		if folder != "" {
			*where = append(*where, "(d.path = ? OR d.path LIKE ? ESCAPE '\\')")
			*args = append(*args, folder, escapeLike(folder)+"/%")
		}
	}
}

func escapeLike(value string) string {
	value = strings.ReplaceAll(value, "\\", "\\\\")
	value = strings.ReplaceAll(value, "%", "\\%")
	value = strings.ReplaceAll(value, "_", "\\_")
	return value
}

func ftsQuery(query string) string {
	tokens := parseQueryTokens(query)
	quoted := make([]string, 0, len(tokens))
	for _, token := range tokens {
		token = strings.TrimSpace(token)
		if token == "" {
			continue
		}
		quoted = append(quoted, "\""+strings.ReplaceAll(token, "\"", "\"\"")+"\"")
	}
	return strings.Join(quoted, " AND ")
}

func parseQueryTokens(query string) []string {
	query = strings.TrimSpace(query)
	if query == "" {
		return nil
	}
	if strings.HasPrefix(query, "\"") && strings.HasSuffix(query, "\"") && len(query) > 1 {
		return []string{strings.Trim(query, "\"")}
	}
	parts := strings.Fields(query)
	result := make([]string, 0, len(parts))
	for index := 0; index < len(parts); index++ {
		part := parts[index]
		if strings.HasPrefix(part, "\"") && !strings.HasSuffix(part, "\"") {
			phrase := strings.TrimPrefix(part, "\"")
			for index+1 < len(parts) {
				index++
				next := parts[index]
				if strings.HasSuffix(next, "\"") {
					phrase += " " + strings.TrimSuffix(next, "\"")
					break
				}
				phrase += " " + next
			}
			result = append(result, phrase)
			continue
		}
		result = append(result, strings.Trim(part, "\""))
	}
	return result
}

func firstToken(query string) string {
	tokens := parseQueryTokens(query)
	if len(tokens) == 0 {
		return ""
	}
	fields := strings.Fields(tokens[0])
	if len(fields) == 0 {
		return tokens[0]
	}
	return fields[0]
}

func makeSnippet(content string, start, end int) string {
	left := start - 80
	if left < 0 {
		left = 0
	}
	right := end + 100
	if right > len(content) {
		right = len(content)
	}
	before := content[left:start]
	after := content[end:right]
	before = strings.ReplaceAll(before, "\n", " ")
	after = strings.ReplaceAll(after, "\n", " ")
	return "…" + before + "[[" + content[start:end] + "]]" + after + "…"
}

func (i *Index) SetStatus(status Status) {
	i.mu.Lock()
	i.status[status.ProjectID] = status
	i.mu.Unlock()
}

func (i *Index) Status(projectID string) Status {
	i.mu.RLock()
	status, ok := i.status[projectID]
	i.mu.RUnlock()
	if !ok {
		return Status{ProjectID: projectID, State: "idle"}
	}
	return status
}

func (i *Index) ProjectIDs(ctx context.Context) ([]string, error) {
	rows, err := i.db.QueryContext(ctx, "SELECT DISTINCT project_id FROM search_documents ORDER BY project_id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func SortHitsByPath(hits []Hit) {
	sort.SliceStable(hits, func(a, b int) bool { return hits[a].Path < hits[b].Path })
}
