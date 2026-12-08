package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/codemap-dev/codemap/backend/internal/intel"
	"github.com/codemap-dev/codemap/backend/internal/project"
	"github.com/codemap-dev/codemap/backend/internal/store"
)

type fakeProject struct {
	node *project.Node
}

func (f *fakeProject) ActiveSummary() *project.ProjectSummary {
	return &project.ProjectSummary{ID: "p_test", Name: "demo", Files: 3, Folders: 2}
}

func (f *fakeProject) File(id string) (*project.Node, error) {
	if id != f.node.ID {
		return nil, project.ErrNotFound
	}
	return f.node, nil
}

func (f *fakeProject) Content(_ context.Context, id string, _ int64, _ int64) (*project.ContentResponse, error) {
	if id != f.node.ID {
		return nil, project.ErrNotFound
	}
	return &project.ContentResponse{
		File: *f.node, Content: "package main\n\nfunc main() {}\n",
		Encoding: "utf-8", LineCount: 3, Size: f.node.Size,
	}, nil
}

func (f *fakeProject) FileSymbols(_ context.Context, id string) (project.SymbolResponse, error) {
	return project.SymbolResponse{
		FileID: id, Path: f.node.Path, Language: f.node.Language,
		Symbols: []intel.Symbol{{Name: "main", Kind: "function", Line: 3, EndLine: 3, Language: "Go"}},
	}, nil
}

func (f *fakeProject) FileDependencies(_ context.Context, id string) (project.DependencyResponse, error) {
	return project.DependencyResponse{
		FileID: id, Path: f.node.Path,
		Dependencies: []intel.Dependency{{FromFileID: id, FromPath: f.node.Path, Specifier: "fmt", Kind: "import", Line: 1, TargetKind: "external", External: true}},
	}, nil
}

func fakeLlama(t *testing.T, calls *atomic.Int32) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/health":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"status":"ok"}`))
		case "/v1/chat/completions":
			calls.Add(1)
			var body chatRequest
			_ = json.NewDecoder(r.Body).Decode(&body)
			if len(body.Messages) < 2 || !strings.Contains(body.Messages[1].Content, "Fichier : src/main.go") {
				http.Error(w, "prompt invalide", http.StatusBadRequest)
				return
			}
			w.Header().Set("Content-Type", "text/event-stream")
			flusher, _ := w.(http.Flusher)
			for _, token := range []string{"## Résumé\n", "Fichier de test.\n", "## Limites\n", "Contexte minimal.\n"} {
				payload, _ := json.Marshal(map[string]any{
					"choices": []any{map[string]any{"delta": map[string]string{"content": token}}},
				})
				fmt.Fprintf(w, "data: %s\n\n", payload)
				if flusher != nil {
					flusher.Flush()
				}
			}
			fmt.Fprint(w, "data: [DONE]\n\n")
		default:
			http.NotFound(w, r)
		}
	}))
}

func newTestManager(t *testing.T, projectSource ProjectSource, endpoint string) (*Manager, *store.Store) {
	t.Helper()
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	manager, err := New(Options{
		Store: st, Projects: projectSource, DataDir: t.TempDir(),
		Endpoint: endpoint, Version: "test",
	})
	if err != nil {
		st.Close()
		t.Fatal(err)
	}
	return manager, st
}

func TestExplainStreamsAndCaches(t *testing.T) {
	var calls atomic.Int32
	server := fakeLlama(t, &calls)
	defer server.Close()
	node := &project.Node{
		ID: "f_main", Type: "file", Name: "main.go", Path: "src/main.go",
		Language: "Go", Size: 32, MTimeNS: 42, ModifiedAt: "2026-01-01T00:00:00Z",
	}
	manager, st := newTestManager(t, &fakeProject{node: node}, server.URL)
	defer st.Close()
	defer manager.Close()
	ctx := context.Background()

	var firstMeta Meta
	var firstText strings.Builder
	_, err := manager.Explain(ctx, "f_main", false, Callbacks{
		OnMeta:  func(meta Meta) error { firstMeta = meta; return nil },
		OnToken: func(token string) error { firstText.WriteString(token); return nil },
	})
	if err != nil {
		t.Fatalf("first explanation: %v", err)
	}
	if firstMeta.Cached || !strings.Contains(firstText.String(), "Fichier de test") {
		t.Fatalf("unexpected first result: meta=%+v text=%q", firstMeta, firstText.String())
	}
	if firstMeta.Facts.Path != "src/main.go" || len(firstMeta.Facts.Symbols) != 1 {
		t.Fatalf("missing static facts: %+v", firstMeta.Facts)
	}
	if calls.Load() != 1 {
		t.Fatalf("expected one inference call, got %d", calls.Load())
	}

	var cachedMeta Meta
	var cachedText strings.Builder
	explanation, err := manager.Explain(ctx, "f_main", false, Callbacks{
		OnMeta:  func(meta Meta) error { cachedMeta = meta; return nil },
		OnToken: func(token string) error { cachedText.WriteString(token); return nil },
	})
	if err != nil {
		t.Fatalf("cached explanation: %v", err)
	}
	if !cachedMeta.Cached || !explanation.Cached {
		t.Fatalf("expected cached result: %+v", cachedMeta)
	}
	if cachedText.String() != firstText.String() {
		t.Fatalf("cached text differs: %q != %q", cachedText.String(), firstText.String())
	}
	if calls.Load() != 1 {
		t.Fatalf("cache hit should not call the model, got %d", calls.Load())
	}

	_, err = manager.Explain(ctx, "f_main", true, Callbacks{
		OnMeta: func(Meta) error { return nil }, OnToken: func(string) error { return nil },
	})
	if err != nil {
		t.Fatalf("forced explanation: %v", err)
	}
	if calls.Load() != 2 {
		t.Fatalf("force should bypass the cache, got %d calls", calls.Load())
	}
}

func TestSettingsAreClampedAndPersisted(t *testing.T) {
	manager, st := newTestManager(t, &fakeProject{node: &project.Node{ID: "f", Type: "file", Path: "a.go"}}, "http://127.0.0.1:1")
	defer st.Close()
	defer manager.Close()
	settings, err := manager.UpdateSettings(context.Background(), Settings{
		Temperature: 9, TopP: 0, MaxTokens: 9000, ContextSize: 100,
		Threads: 100, IdleUnloadSeconds: 99999, RuntimePath: "  /tmp/llama-server  ",
	})
	if err != nil {
		t.Fatal(err)
	}
	if settings.Temperature != 2 || settings.TopP != 0.05 {
		t.Fatalf("temperature/top_p not clamped: %+v", settings)
	}
	if settings.MaxTokens != 2048 || settings.ContextSize != 2048 {
		t.Fatalf("token/context not clamped: %+v", settings)
	}
	if settings.Threads != 64 || settings.IdleUnloadSeconds != 3600 {
		t.Fatalf("threads/idle not clamped: %+v", settings)
	}
	if settings.RuntimePath != "/tmp/llama-server" {
		t.Fatalf("runtime path not trimmed: %q", settings.RuntimePath)
	}
	reloaded, err := LoadSettings(context.Background(), st)
	if err != nil || reloaded.ContextSize != 2048 || reloaded.RuntimePath != "/tmp/llama-server" {
		t.Fatalf("settings not persisted: %+v %v", reloaded, err)
	}
}

func TestPromptContainsFactsAndTruncationNotice(t *testing.T) {
	facts := Facts{
		Path: "src/main.go", Language: "Go", Size: 1024, Lines: 20,
		ProjectName: "demo", ProjectFiles: 2, ProjectFolders: 1,
		Symbols:      []intel.Symbol{{Name: "main", Kind: "function", Line: 3}},
		Dependencies: []intel.Dependency{{Specifier: "fmt", Kind: "import", Line: 1, External: true}},
	}
	messages := buildMessages(facts, "package main", true)
	if len(messages) != 2 || messages[0].Role != "system" {
		t.Fatalf("unexpected messages: %+v", messages)
	}
	user := messages[1].Content
	for _, expected := range []string{"src/main.go", "main (function, ligne 3)", "fmt → fmt", "tronqué"} {
		if !strings.Contains(user, expected) {
			t.Fatalf("prompt missing %q: %s", expected, user)
		}
	}
	if !strings.Contains(messages[0].Content, "N'invente jamais") || !strings.Contains(messages[0].Content, "## Résumé") {
		t.Fatal("system prompt is missing the no-invention rule or the section structure")
	}
}

func TestModelStatusForCustomFile(t *testing.T) {
	path := t.TempDir() + "/custom.gguf"
	if err := writeFile(path, "model"); err != nil {
		t.Fatal(err)
	}
	manager, st := newTestManager(t, &fakeProject{node: &project.Node{ID: "f", Type: "file", Path: "a.go"}}, "")
	defer st.Close()
	manager.options.ModelPath = path
	status := manager.modelStatus()
	if !status.Present || !status.Verified || status.Size == 0 {
		t.Fatalf("custom model not detected: %+v", status)
	}
}

func writeFile(path, data string) error {
	return os.WriteFile(path, []byte(data), 0o644)
}
