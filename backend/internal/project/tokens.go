package project

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"time"
)

type tokenEntry struct {
	path      string
	expiresAt time.Time
}

func (m *Manager) PickAndRegister(ctx context.Context) (*PickResult, error) {
	path, err := PickFolder(ctx)
	if err != nil {
		return nil, err
	}
	return m.RegisterPickedPath(path)
}

func (m *Manager) RegisterPickedPath(path string) (*PickResult, error) {
	canonical, err := CanonicalRoot(path)
	if err != nil {
		return nil, err
	}
	buffer := make([]byte, 24)
	if _, err := rand.Read(buffer); err != nil {
		return nil, fmt.Errorf("generator token: %w", err)
	}
	token := hex.EncodeToString(buffer)
	expiresAt := time.Now().UTC().Add(10 * time.Minute)

	m.tokenMu.Lock()
	m.cleanupTokensLocked()
	m.tokens[token] = tokenEntry{path: canonical, expiresAt: expiresAt}
	m.tokenMu.Unlock()

	return &PickResult{
		Token:     token,
		Name:      displayRootName(canonical),
		Path:      canonical,
		ExpiresAt: expiresAt.Format(time.RFC3339),
	}, nil
}

func (m *Manager) ConsumeToken(token string) (string, error) {
	m.tokenMu.Lock()
	defer m.tokenMu.Unlock()
	m.cleanupTokensLocked()
	entry, ok := m.tokens[token]
	if !ok || time.Now().After(entry.expiresAt) {
		delete(m.tokens, token)
		return "", ErrToken
	}
	delete(m.tokens, token)
	return entry.path, nil
}

func (m *Manager) cleanupTokensLocked() {
	now := time.Now()
	for key, entry := range m.tokens {
		if now.After(entry.expiresAt) {
			delete(m.tokens, key)
		}
	}
}

func (m *Manager) OpenByID(ctx context.Context, projectID string) (*ProjectSummary, error) {
	record, err := m.store.GetProject(ctx, projectID)
	if err != nil {
		if err == errProjectMissing {
			return nil, ErrNotFound
		}
		return nil, err
	}
	exclusions, err := decodeExclusions(record.ExclusionsJSON)
	if err != nil {
		return nil, err
	}
	return m.OpenPath(ctx, record.Root, exclusions)
}

func (m *Manager) OpenToken(ctx context.Context, token string) (*ProjectSummary, error) {
	path, err := m.ConsumeToken(token)
	if err != nil {
		return nil, err
	}
	return m.OpenPath(ctx, path, nil)
}
