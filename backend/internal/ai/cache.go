package ai

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"time"
)

type cachedExplanation struct {
	Text        string
	Facts       Facts
	GeneratedAt string
	DurationMs  int64
}

type Cache struct {
	db *sql.DB
}

func NewCache(db *sql.DB) (*Cache, error) {
	if db == nil {
		return nil, nil
	}
	cache := &Cache{db: db}
	_, err := db.Exec(`CREATE TABLE IF NOT EXISTS ai_explanations (
		project_id TEXT NOT NULL,
		file_id TEXT NOT NULL,
		content_key TEXT NOT NULL,
		model_id TEXT NOT NULL,
		prompt_version TEXT NOT NULL,
		result TEXT NOT NULL,
		facts_json TEXT NOT NULL,
		created_at TEXT NOT NULL,
		duration_ms INTEGER NOT NULL,
		PRIMARY KEY(project_id, file_id)
	)`)
	if err != nil {
		return nil, fmt.Errorf("initialize AI cache: %w", err)
	}
	return cache, nil
}

func (c *Cache) Get(ctx context.Context, projectID, fileID, contentKey, modelID, promptVersion string) (cachedExplanation, bool, error) {
	if c == nil {
		return cachedExplanation{}, false, nil
	}
	var result, factsJSON, createdAt string
	var duration int64
	err := c.db.QueryRowContext(ctx, `SELECT result, facts_json, created_at, duration_ms
		FROM ai_explanations
		WHERE project_id = ? AND file_id = ? AND content_key = ? AND model_id = ? AND prompt_version = ?`,
		projectID, fileID, contentKey, modelID, promptVersion).Scan(&result, &factsJSON, &createdAt, &duration)
	if err == sql.ErrNoRows {
		return cachedExplanation{}, false, nil
	}
	if err != nil {
		return cachedExplanation{}, false, err
	}
	var facts Facts
	if err := json.Unmarshal([]byte(factsJSON), &facts); err != nil {
		return cachedExplanation{}, false, nil
	}
	return cachedExplanation{Text: result, Facts: facts, GeneratedAt: createdAt, DurationMs: duration}, true, nil
}

func (c *Cache) Put(ctx context.Context, projectID, fileID, contentKey, modelID, promptVersion, result string, facts Facts, duration time.Duration) error {
	if c == nil {
		return nil
	}
	factsJSON, err := json.Marshal(facts)
	if err != nil {
		return err
	}
	_, err = c.db.ExecContext(ctx, `INSERT INTO ai_explanations
		(project_id, file_id, content_key, model_id, prompt_version, result, facts_json, created_at, duration_ms)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(project_id, file_id) DO UPDATE SET
			content_key = excluded.content_key,
			model_id = excluded.model_id,
			prompt_version = excluded.prompt_version,
			result = excluded.result,
			facts_json = excluded.facts_json,
			created_at = excluded.created_at,
			duration_ms = excluded.duration_ms`,
		projectID, fileID, contentKey, modelID, promptVersion, result, string(factsJSON),
		time.Now().UTC().Format(time.RFC3339), duration.Milliseconds())
	if err != nil {
		return fmt.Errorf("cache AI explanation: %w", err)
	}
	return nil
}

func (c *Cache) ClearProject(ctx context.Context, projectID string) error {
	if c == nil {
		return nil
	}
	_, err := c.db.ExecContext(ctx, "DELETE FROM ai_explanations WHERE project_id = ?", projectID)
	return err
}

func (c *Cache) Count(ctx context.Context, projectID string) (int, error) {
	if c == nil {
		return 0, nil
	}
	var count int
	err := c.db.QueryRowContext(ctx, "SELECT COUNT(*) FROM ai_explanations WHERE project_id = ?", projectID).Scan(&count)
	return count, err
}
