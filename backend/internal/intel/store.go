package intel

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"fmt"
	"strings"
	"time"
)

type Store struct {
	db *sql.DB
}

func New(db *sql.DB) (*Store, error) {
	store := &Store{db: db}
	if err := store.migrate(); err != nil {
		return nil, err
	}
	return store, nil
}

func (s *Store) migrate() error {
	statements := []string{
		`CREATE TABLE IF NOT EXISTS intel_meta (
			project_id TEXT NOT NULL,
			file_id TEXT NOT NULL,
			path TEXT NOT NULL,
			language TEXT NOT NULL,
			content_hash TEXT NOT NULL,
			parser_version TEXT NOT NULL,
			analyzed_at TEXT NOT NULL,
			PRIMARY KEY(project_id, file_id)
		)`,
		`CREATE TABLE IF NOT EXISTS intel_symbols (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			project_id TEXT NOT NULL,
			file_id TEXT NOT NULL,
			name TEXT NOT NULL,
			kind TEXT NOT NULL,
			language TEXT NOT NULL,
			line INTEGER NOT NULL,
			end_line INTEGER NOT NULL,
			container TEXT NOT NULL DEFAULT '',
			signature TEXT NOT NULL DEFAULT '',
			method TEXT NOT NULL,
			confidence REAL NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS intel_symbols_file ON intel_symbols(project_id, file_id)`,
		`CREATE INDEX IF NOT EXISTS intel_symbols_name ON intel_symbols(project_id, name)`,
		`CREATE TABLE IF NOT EXISTS intel_imports (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			project_id TEXT NOT NULL,
			file_id TEXT NOT NULL,
			specifier TEXT NOT NULL,
			kind TEXT NOT NULL,
			line INTEGER NOT NULL,
			method TEXT NOT NULL,
			confidence REAL NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS intel_imports_file ON intel_imports(project_id, file_id)`,
	}
	for _, statement := range statements {
		if _, err := s.db.Exec(statement); err != nil {
			return fmt.Errorf("initialize intelligence store: %w", err)
		}
	}
	return nil
}

func Hash(content string) string {
	sum := sha256.Sum256([]byte(content))
	return hex.EncodeToString(sum[:])
}

func (s *Store) UpToDate(ctx context.Context, projectID, fileID, contentHash, parserVersion string) (bool, error) {
	var storedHash, storedVersion string
	err := s.db.QueryRowContext(ctx, `SELECT content_hash, parser_version FROM intel_meta
		WHERE project_id = ? AND file_id = ?`, projectID, fileID).Scan(&storedHash, &storedVersion)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return storedHash == contentHash && storedVersion == parserVersion, nil
}

func (s *Store) Replace(ctx context.Context, projectID string, analysis Analysis) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, "DELETE FROM intel_symbols WHERE project_id = ? AND file_id = ?", projectID, analysis.FileID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM intel_imports WHERE project_id = ? AND file_id = ?", projectID, analysis.FileID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO intel_meta
		(project_id, file_id, path, language, content_hash, parser_version, analyzed_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(project_id, file_id) DO UPDATE SET
			path = excluded.path, language = excluded.language, content_hash = excluded.content_hash,
			parser_version = excluded.parser_version, analyzed_at = excluded.analyzed_at`,
		projectID, analysis.FileID, analysis.Path, analysis.Language, analysis.ContentHash,
		analysis.ParserVersion, time.Now().UTC().Format(time.RFC3339)); err != nil {
		return err
	}
	symbolStmt, err := tx.PrepareContext(ctx, `INSERT INTO intel_symbols
		(project_id, file_id, name, kind, language, line, end_line, container, signature, method, confidence)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
	if err != nil {
		return err
	}
	defer symbolStmt.Close()
	for _, symbol := range analysis.Symbols {
		if _, err := symbolStmt.ExecContext(ctx, projectID, analysis.FileID, symbol.Name, symbol.Kind,
			symbol.Language, symbol.Line, symbol.EndLine, symbol.Container, symbol.Signature,
			symbol.Method, symbol.Confidence); err != nil {
			return err
		}
	}
	importStmt, err := tx.PrepareContext(ctx, `INSERT INTO intel_imports
		(project_id, file_id, specifier, kind, line, method, confidence)
		VALUES (?, ?, ?, ?, ?, ?, ?)`)
	if err != nil {
		return err
	}
	defer importStmt.Close()
	for _, imp := range analysis.Imports {
		if _, err := importStmt.ExecContext(ctx, projectID, analysis.FileID, imp.Specifier, imp.Kind,
			imp.Line, imp.Method, imp.Confidence); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) DeleteFile(ctx context.Context, projectID, fileID string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, table := range []string{"intel_symbols", "intel_imports", "intel_meta"} {
		if _, err := tx.ExecContext(ctx, "DELETE FROM "+table+" WHERE project_id = ? AND file_id = ?", projectID, fileID); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) Prune(ctx context.Context, projectID string, keep map[string]struct{}) error {
	rows, err := s.db.QueryContext(ctx, "SELECT file_id FROM intel_meta WHERE project_id = ?", projectID)
	if err != nil {
		return err
	}
	var stale []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		if _, ok := keep[id]; !ok {
			stale = append(stale, id)
		}
	}
	if err := rows.Close(); err != nil {
		return err
	}
	for _, id := range stale {
		if err := s.DeleteFile(ctx, projectID, id); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) SymbolsForFile(ctx context.Context, projectID, fileID string) ([]Symbol, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT name, kind, language, line, end_line, container, signature, method, confidence
		FROM intel_symbols WHERE project_id = ? AND file_id = ? ORDER BY line, name`, projectID, fileID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var symbols []Symbol
	for rows.Next() {
		var symbol Symbol
		if err := rows.Scan(&symbol.Name, &symbol.Kind, &symbol.Language, &symbol.Line, &symbol.EndLine,
			&symbol.Container, &symbol.Signature, &symbol.Method, &symbol.Confidence); err != nil {
			return nil, err
		}
		symbols = append(symbols, symbol)
	}
	return symbols, rows.Err()
}

func (s *Store) ImportsForFile(ctx context.Context, projectID, fileID string) ([]Import, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT specifier, kind, line, method, confidence
		FROM intel_imports WHERE project_id = ? AND file_id = ? ORDER BY line`, projectID, fileID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var imports []Import
	for rows.Next() {
		var imp Import
		if err := rows.Scan(&imp.Specifier, &imp.Kind, &imp.Line, &imp.Method, &imp.Confidence); err != nil {
			return nil, err
		}
		imports = append(imports, imp)
	}
	return imports, rows.Err()
}

func (s *Store) AllImports(ctx context.Context, projectID string) ([]StoredImport, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT i.file_id, COALESCE(m.path, ''), i.specifier, i.kind, i.line, i.method, i.confidence
		FROM intel_imports i LEFT JOIN intel_meta m ON m.project_id = i.project_id AND m.file_id = i.file_id
		WHERE i.project_id = ? ORDER BY i.file_id, i.line`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var imports []StoredImport
	for rows.Next() {
		var entry StoredImport
		if err := rows.Scan(&entry.FileID, &entry.Path, &entry.Import.Specifier, &entry.Import.Kind,
			&entry.Import.Line, &entry.Import.Method, &entry.Import.Confidence); err != nil {
			return nil, err
		}
		imports = append(imports, entry)
	}
	return imports, rows.Err()
}

func (s *Store) SearchSymbols(ctx context.Context, projectID, query string, limit int) ([]SymbolHit, error) {
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, nil
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows, err := s.db.QueryContext(ctx, `SELECT s.file_id, m.path, s.language, s.name, s.kind, s.line, s.end_line,
		s.container, s.signature, s.method, s.confidence
		FROM intel_symbols s JOIN intel_meta m ON m.project_id = s.project_id AND m.file_id = s.file_id
		WHERE s.project_id = ? AND lower(s.name) LIKE lower(?)
		ORDER BY length(s.name), s.name, m.path LIMIT ?`,
		projectID, "%"+query+"%", limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var hits []SymbolHit
	for rows.Next() {
		var hit SymbolHit
		if err := rows.Scan(&hit.FileID, &hit.Path, &hit.Language, &hit.Symbol.Name, &hit.Symbol.Kind,
			&hit.Symbol.Line, &hit.Symbol.EndLine, &hit.Symbol.Container, &hit.Symbol.Signature,
			&hit.Symbol.Method, &hit.Symbol.Confidence); err != nil {
			return nil, err
		}
		hit.Symbol.Language = hit.Language
		hits = append(hits, hit)
	}
	return hits, rows.Err()
}

func (s *Store) CountSymbols(ctx context.Context, projectID string) (int, error) {
	var count int
	err := s.db.QueryRowContext(ctx, "SELECT COUNT(*) FROM intel_symbols WHERE project_id = ?", projectID).Scan(&count)
	return count, err
}

func (s *Store) ImportsForFileWithPath(ctx context.Context, projectID, fileID string) ([]StoredImport, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT i.file_id, COALESCE(m.path, ''), i.specifier, i.kind, i.line, i.method, i.confidence
		FROM intel_imports i LEFT JOIN intel_meta m ON m.project_id = i.project_id AND m.file_id = i.file_id
		WHERE i.project_id = ? AND i.file_id = ? ORDER BY i.line`, projectID, fileID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var entries []StoredImport
	for rows.Next() {
		var entry StoredImport
		if err := rows.Scan(&entry.FileID, &entry.Path, &entry.Import.Specifier, &entry.Import.Kind,
			&entry.Import.Line, &entry.Import.Method, &entry.Import.Confidence); err != nil {
			return nil, err
		}
		entries = append(entries, entry)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return entries, nil
}

func (s *Store) FileMeta(ctx context.Context, projectID string) (map[string]string, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT file_id, path FROM intel_meta WHERE project_id = ?", projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	meta := make(map[string]string)
	for rows.Next() {
		var id, path string
		if err := rows.Scan(&id, &path); err != nil {
			return nil, err
		}
		meta[id] = path
	}
	return meta, rows.Err()
}
