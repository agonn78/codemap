package httpapi

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/codemap-dev/codemap/backend/internal/project"
	"github.com/codemap-dev/codemap/backend/internal/realtime"
	"github.com/codemap-dev/codemap/backend/internal/store"
)

func writeProjectFile(t *testing.T, root, relative, content string) {
	t.Helper()
	absolute := filepath.Join(root, filepath.FromSlash(relative))
	if err := os.MkdirAll(filepath.Dir(absolute), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(absolute, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func newProjectAPI(t *testing.T) (*httptest.Server, *project.Manager, string) {
	t.Helper()
	root := t.TempDir()
	writeProjectFile(t, root, "README.md", "# API project\n")
	writeProjectFile(t, root, "src/main.go", "package main\nfunc main() {}\n")
	writeProjectFile(t, root, "src/app.ts", "export const value = 1;\n")
	writeProjectFile(t, root, "docs/guide.md", "# Guide\n")
	writeProjectFile(t, root, "assets/logo.png", "binary-ish")
	writeProjectFile(t, root, "debug.log", "exclude me\n")

	db, err := store.Open(filepath.Join(t.TempDir(), "api.db"))
	if err != nil {
		t.Fatal(err)
	}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	hub := realtime.NewHub(logger)
	manager := project.NewManager(context.Background(), db, hub, logger, project.ManagerOptions{ContentChunkBytes: 64})
	server := New(Options{Store: db, Hub: hub, Projects: manager, Version: "test", Logger: logger})
	ts := httptest.NewServer(server.Handler())
	t.Cleanup(func() {
		ts.Close()
		manager.Close()
		hub.Close()
		_ = db.Close()
	})
	return ts, manager, root
}

func getJSON(t *testing.T, target string, destination any) int {
	t.Helper()
	response, err := http.Get(target)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if destination != nil {
		if err := json.NewDecoder(response.Body).Decode(destination); err != nil {
			t.Fatalf("decode %s: %v", target, err)
		}
	}
	return response.StatusCode
}

func postJSON(t *testing.T, target, body string, destination any) int {
	t.Helper()
	request, err := http.NewRequest(http.MethodPost, target, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if destination != nil {
		if err := json.NewDecoder(response.Body).Decode(destination); err != nil {
			t.Fatalf("decode %s: %v", target, err)
		}
	}
	return response.StatusCode
}

func TestV1ProjectOpenTreeContentSearchFlow(t *testing.T) {
	ts, manager, _ := newProjectAPI(t)
	if status := getJSON(t, ts.URL+"/api/v1/tree", nil); status != http.StatusConflict {
		t.Fatalf("tree without project: got %d", status)
	}

	pick, err := manager.RegisterPickedPath(filepath.Join(t.TempDir(), "unused"))
	if err == nil {
		t.Fatalf("registering a missing folder should fail: %+v", pick)
	}

	root := t.TempDir()
	writeProjectFile(t, root, "src/main.go", "package main\n")
	writeProjectFile(t, root, "src/app.ts", "export const x = 1;\n")
	writeProjectFile(t, root, "docs/readme.md", "# hello\n")
	writeProjectFile(t, root, "debug.log", "log\n")
	pick, err = manager.RegisterPickedPath(root)
	if err != nil {
		t.Fatal(err)
	}
	var opened struct {
		Project project.ProjectSummary `json:"project"`
	}
	if status := postJSON(t, ts.URL+"/api/v1/projects/open", `{"token":"`+pick.Token+`"}`, &opened); status != http.StatusOK {
		t.Fatalf("open token: got %d", status)
	}
	if opened.Project.Files != 4 || opened.Project.ID == "" {
		t.Fatalf("unexpected project: %+v", opened.Project)
	}

	var first project.TreePage
	if status := getJSON(t, ts.URL+"/api/v1/tree?offset=0&limit=2", &first); status != http.StatusOK {
		t.Fatalf("tree page 1: got %d", status)
	}
	if first.Total < 5 || len(first.Nodes) != 2 {
		t.Fatalf("unexpected page 1: %+v", first)
	}
	var second project.TreePage
	if status := getJSON(t, ts.URL+"/api/v1/tree?offset=2&limit=2", &second); status != http.StatusOK {
		t.Fatalf("tree page 2: got %d", status)
	}
	if len(second.Nodes) != 2 || second.Nodes[0].ID == first.Nodes[0].ID {
		t.Fatalf("pagination did not advance: %+v", second)
	}

	var all project.TreePage
	if status := getJSON(t, ts.URL+"/api/v1/tree?limit=100", &all); status != http.StatusOK {
		t.Fatalf("tree all: got %d", status)
	}
	var mainNode *project.Node
	var logNode *project.Node
	for index := range all.Nodes {
		if all.Nodes[index].Path == "src/main.go" {
			mainNode = &all.Nodes[index]
		}
		if all.Nodes[index].Path == "debug.log" {
			logNode = &all.Nodes[index]
		}
	}
	if mainNode == nil || logNode == nil {
		t.Fatalf("expected nodes missing: %+v", all.Nodes)
	}

	var file project.Node
	if status := getJSON(t, ts.URL+"/api/v1/files/"+mainNode.ID, &file); status != http.StatusOK || file.Path != "src/main.go" {
		t.Fatalf("file detail: %d %+v", status, file)
	}
	var content project.ContentResponse
	if status := getJSON(t, ts.URL+"/api/v1/files/"+mainNode.ID+"/content", &content); status != http.StatusOK {
		t.Fatalf("content: got %d", status)
	}
	if content.Binary || !strings.Contains(content.Content, "package main") || content.LineCount != 2 {
		t.Fatalf("unexpected content: %+v", content)
	}

	var search project.SearchResponse
	if status := getJSON(t, ts.URL+"/api/v1/search?q=MAIN&ext=.go", &search); status != http.StatusOK {
		t.Fatalf("search: got %d", status)
	}
	if search.Total != 1 || search.Results[0].Path != "src/main.go" {
		t.Fatalf("unexpected search: %+v", search)
	}

	var projects project.ProjectsResponse
	if status := getJSON(t, ts.URL+"/api/v1/projects", &projects); status != http.StatusOK || projects.Active == nil {
		t.Fatalf("projects: %d %+v", status, projects)
	}

	var refreshed struct {
		Project project.ProjectSummary `json:"project"`
	}
	if status := postJSON(t, ts.URL+"/api/v1/refresh", "{}", &refreshed); status != http.StatusOK {
		t.Fatalf("refresh: got %d", status)
	}
	if refreshed.Project.Revision <= opened.Project.Revision {
		t.Fatal("revision did not increase")
	}

	request, _ := http.NewRequest(http.MethodPut, ts.URL+"/api/v1/projects/"+opened.Project.ID+"/exclusions", strings.NewReader(`{"patterns":["*.log"]}`))
	request.Header.Set("Content-Type", "application/json")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("exclusions: got %d", response.StatusCode)
	}
	var afterExclusions project.TreePage
	if status := getJSON(t, ts.URL+"/api/v1/tree?limit=100", &afterExclusions); status != http.StatusOK {
		t.Fatal(status)
	}
	for _, node := range afterExclusions.Nodes {
		if node.Path == "debug.log" {
			t.Fatal("excluded node still present")
		}
	}
}

func waitForIndexReady(t *testing.T, manager *project.Manager) {
	t.Helper()
	for attempt := 0; attempt < 80; attempt++ {
		status := manager.SearchStatus()
		if status.State == "ready" && status.Indexed >= 1 {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatalf("index not ready: %+v", manager.SearchStatus())
}

func TestV1ContentSearchIndexStatusAndRebuild(t *testing.T) {
	ts, manager, root := newProjectAPI(t)
	writeProjectFile(t, root, "searchme.txt", "alpha\nunique needle phrase\nomega\n")
	pick, err := manager.RegisterPickedPath(root)
	if err != nil {
		t.Fatal(err)
	}
	if status := postJSON(t, ts.URL+"/api/v1/projects/open", `{"token":"`+pick.Token+`"}`, nil); status != http.StatusOK {
		t.Fatalf("open: %d", status)
	}
	waitForIndexReady(t, manager)

	var status map[string]any
	if code := getJSON(t, ts.URL+"/api/v1/index/status", &status); code != http.StatusOK {
		t.Fatalf("status: %d", code)
	}
	if status["state"] != "ready" {
		t.Fatalf("unexpected status: %+v", status)
	}

	var content project.ContentSearchResponse
	if code := getJSON(t, ts.URL+"/api/v1/search/content?q=needle&ext=.txt&limit=10", &content); code != http.StatusOK {
		t.Fatalf("content search: %d", code)
	}
	if len(content.Results) != 1 || content.Results[0].Node.Path != "searchme.txt" {
		t.Fatalf("unexpected content results: %+v", content)
	}
	if content.Results[0].Line != 2 || !strings.Contains(content.Results[0].Snippet, "needle") {
		t.Fatalf("unexpected snippet: %+v", content.Results[0])
	}

	var scoped project.ContentSearchResponse
	if code := getJSON(t, ts.URL+"/api/v1/search?scope=content&q=unique&limit=10", &scoped); code != http.StatusOK {
		t.Fatalf("scoped search: %d", code)
	}
	if len(scoped.Results) != 1 {
		t.Fatalf("scoped missing: %+v", scoped)
	}

	var regex project.ContentSearchResponse
	if code := getJSON(t, ts.URL+"/api/v1/search/content?q=unique.*needle&regex=true&limit=10", &regex); code != http.StatusOK || len(regex.Results) != 1 {
		t.Fatalf("regex request: %d %+v", code, regex)
	}

	var rebuilt map[string]any
	if code := postJSON(t, ts.URL+"/api/v1/index/rebuild", "{}", &rebuilt); code != http.StatusAccepted {
		t.Fatalf("rebuild: %d %+v", code, rebuilt)
	}
	waitForIndexReady(t, manager)
	if code := getJSON(t, ts.URL+"/api/v1/search/content?q=omega&limit=10", &content); code != http.StatusOK || len(content.Results) != 1 {
		t.Fatalf("search after rebuild: %d %+v", code, content)
	}
}

func TestV1OpenRejectsBrowserPathsAndInvalidTokens(t *testing.T) {
	ts, _, _ := newProjectAPI(t)
	if status := postJSON(t, ts.URL+"/api/v1/projects/open", `{"path":"C:\\Windows\\System32"}`, nil); status != http.StatusBadRequest {
		t.Fatalf("absolute path accepted: got %d", status)
	}
	if status := postJSON(t, ts.URL+"/api/v1/projects/open", `{"path":"/etc"}`, nil); status != http.StatusBadRequest {
		t.Fatalf("absolute unix path accepted: got %d", status)
	}
	if status := postJSON(t, ts.URL+"/api/v1/projects/open", `{"token":"not-a-token"}`, nil); status != http.StatusForbidden {
		t.Fatalf("bad token: got %d", status)
	}
	if status := postJSON(t, ts.URL+"/api/v1/projects/open", `{"token":""}`, nil); status != http.StatusBadRequest {
		t.Fatalf("empty token: got %d", status)
	}
}

func TestV1BinaryAndDeletedFile(t *testing.T) {
	ts, manager, root := newProjectAPI(t)
	pick, err := manager.RegisterPickedPath(root)
	if err != nil {
		t.Fatal(err)
	}
	if status := postJSON(t, ts.URL+"/api/v1/projects/open", `{"token":"`+pick.Token+`"}`, nil); status != http.StatusOK {
		t.Fatal(status)
	}
	var tree project.TreePage
	getJSON(t, ts.URL+"/api/v1/tree?limit=100", &tree)
	var binary *project.Node
	var text *project.Node
	for index := range tree.Nodes {
		if tree.Nodes[index].Path == "assets/logo.png" {
			binary = &tree.Nodes[index]
		}
		if tree.Nodes[index].Path == "README.md" {
			text = &tree.Nodes[index]
		}
	}
	if binary == nil || text == nil {
		t.Fatal("expected nodes missing")
	}
	var content project.ContentResponse
	if status := getJSON(t, ts.URL+"/api/v1/files/"+binary.ID+"/content", &content); status != http.StatusOK || !content.Binary {
		t.Fatalf("binary content: %d %+v", status, content)
	}
	if err := os.Remove(filepath.Join(root, "README.md")); err != nil {
		t.Fatal(err)
	}
	if status := getJSON(t, ts.URL+"/api/v1/files/"+text.ID+"/content", nil); status != http.StatusNotFound {
		t.Fatalf("deleted file: got %d", status)
	}
	if status := getJSON(t, ts.URL+"/api/v1/files/f_invalid/content", nil); status != http.StatusNotFound {
		t.Fatalf("invalid id: got %d", status)
	}
}

func TestV1PreferencesStillWorkWithProjectServer(t *testing.T) {
	ts, _, _ := newProjectAPI(t)
	request, _ := http.NewRequest(http.MethodPut, ts.URL+"/api/preferences", strings.NewReader(`{"ui.panelOpen":false}`))
	request.Header.Set("Content-Type", "application/json")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatal(response.StatusCode)
	}
	var preferences map[string]any
	getJSON(t, ts.URL+"/api/preferences", &preferences)
	if preferences["ui.panelOpen"] != false {
		t.Fatalf("unexpected preferences: %+v", preferences)
	}
}
