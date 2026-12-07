package intel

import (
	"context"
	"time"
)

// ReplaceBatch stores analyses for many files in one transaction.
func (s *Store) ReplaceBatch(ctx context.Context, projectID string, analyses []Analysis) error {
	if len(analyses) == 0 {
		return nil
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := time.Now().UTC().Format(time.RFC3339)
	meta, err := tx.PrepareContext(ctx, `INSERT INTO intel_meta
		(project_id, file_id, path, language, content_hash, parser_version, analyzed_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(project_id, file_id) DO UPDATE SET
			path = excluded.path, language = excluded.language, content_hash = excluded.content_hash,
			parser_version = excluded.parser_version, analyzed_at = excluded.analyzed_at`)
	if err != nil {
		return err
	}
	defer meta.Close()
	symbolStmt, err := tx.PrepareContext(ctx, `INSERT INTO intel_symbols
		(project_id, file_id, name, kind, language, line, end_line, container, signature, method, confidence)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
	if err != nil {
		return err
	}
	defer symbolStmt.Close()
	importStmt, err := tx.PrepareContext(ctx, `INSERT INTO intel_imports
		(project_id, file_id, specifier, kind, line, method, confidence)
		VALUES (?, ?, ?, ?, ?, ?, ?)`)
	if err != nil {
		return err
	}
	defer importStmt.Close()
	deleteSymbols, err := tx.PrepareContext(ctx, "DELETE FROM intel_symbols WHERE project_id = ? AND file_id = ?")
	if err != nil {
		return err
	}
	defer deleteSymbols.Close()
	deleteImports, err := tx.PrepareContext(ctx, "DELETE FROM intel_imports WHERE project_id = ? AND file_id = ?")
	if err != nil {
		return err
	}
	defer deleteImports.Close()
	for _, analysis := range analyses {
		if _, err := deleteSymbols.ExecContext(ctx, projectID, analysis.FileID); err != nil {
			return err
		}
		if _, err := deleteImports.ExecContext(ctx, projectID, analysis.FileID); err != nil {
			return err
		}
		if _, err := meta.ExecContext(ctx, projectID, analysis.FileID, analysis.Path, analysis.Language,
			analysis.ContentHash, analysis.ParserVersion, now); err != nil {
			return err
		}
		for _, symbol := range analysis.Symbols {
			if _, err := symbolStmt.ExecContext(ctx, projectID, analysis.FileID, symbol.Name, symbol.Kind,
				symbol.Language, symbol.Line, symbol.EndLine, symbol.Container, symbol.Signature,
				symbol.Method, symbol.Confidence); err != nil {
				return err
			}
		}
		for _, imp := range analysis.Imports {
			if _, err := importStmt.ExecContext(ctx, projectID, analysis.FileID, imp.Specifier, imp.Kind,
				imp.Line, imp.Method, imp.Confidence); err != nil {
				return err
			}
		}
	}
	return tx.Commit()
}
