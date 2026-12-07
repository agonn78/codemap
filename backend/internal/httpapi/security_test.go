package httpapi

import (
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
)

func TestV1ContentSearchRejectsUnsafeInput(t *testing.T) {
	ts, manager, root := newProjectAPI(t)
	writeProjectFile(t, root, "notes.txt", "alpha needle\n")
	pick, err := manager.RegisterPickedPath(root)
	if err != nil {
		t.Fatal(err)
	}
	if status := postJSON(t, ts.URL+"/api/v1/projects/open", `{"token":"`+pick.Token+`"}`, nil); status != http.StatusOK {
		t.Fatalf("open: %d", status)
	}
	waitForIndexReady(t, manager)

	cases := []string{
		"/api/v1/search/content?q=needle&folder=" + url.QueryEscape("../outside"),
		"/api/v1/search/content?q=needle&folder=" + url.QueryEscape("../../etc"),
		"/api/v1/search/content?q=" + strings.Repeat("a", 300),
		"/api/v1/search/content?q=needle&limit=500",
		"/api/v1/search/content?q=needle&offset=5000",
		"/api/v1/search/content?q=needle&limit=0",
		"/api/v1/graph/dependencies?focus=x&depth=0",
		"/api/v1/graph/dependencies?focus=x&direction=sideways",
		"/api/v1/symbols?q=needle&limit=500",
	}
	for _, target := range cases {
		if code := getJSON(t, ts.URL+target, nil); code != http.StatusBadRequest {
			t.Fatalf("%s: got %d, want 400", target, code)
		}
	}
}

func TestV1ContentSearchEscapesFTSOperators(t *testing.T) {
	ts, manager, root := newProjectAPI(t)
	writeProjectFile(t, root, "notes.txt", "alpha needle\nsecond line\n")
	pick, err := manager.RegisterPickedPath(root)
	if err != nil {
		t.Fatal(err)
	}
	if status := postJSON(t, ts.URL+"/api/v1/projects/open", `{"token":"`+pick.Token+`"}`, nil); status != http.StatusOK {
		t.Fatalf("open: %d", status)
	}
	waitForIndexReady(t, manager)

	for _, query := range []string{`"`, `OR`, `NEAR(`, `*`, `col:value`, `-`, `()`, `needle OR second`, `^needle`, `a"b`} {
		target := ts.URL + "/api/v1/search/content?q=" + url.QueryEscape(query) + "&limit=5"
		var body struct {
			Total   int `json:"total"`
			Results []struct {
				Snippet string `json:"snippet"`
			} `json:"results"`
		}
		code := getJSON(t, target, &body)
		if code != http.StatusOK {
			t.Fatalf("query %q: %d", query, code)
		}
		for _, result := range body.Results {
			if strings.Contains(result.Snippet, "<") && strings.Contains(result.Snippet, ">") {
				t.Fatalf("snippet looks like markup: %q", result.Snippet)
			}
		}
	}
}

func TestV1SymlinkEscapeIsNotExposed(t *testing.T) {
	outside := t.TempDir()
	if err := os.WriteFile(filepath.Join(outside, "secret.txt"), []byte("top secret needle\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	ts, manager, root := newProjectAPI(t)
	writeProjectFile(t, root, "notes.txt", "alpha needle\n")
	link := filepath.Join(root, "escape.txt")
	if err := os.Symlink(filepath.Join(outside, "secret.txt"), link); err != nil {
		t.Skipf("symlinks unavailable: %v", err)
	}
	pick, err := manager.RegisterPickedPath(root)
	if err != nil {
		t.Fatal(err)
	}
	if status := postJSON(t, ts.URL+"/api/v1/projects/open", `{"token":"`+pick.Token+`"}`, nil); status != http.StatusOK {
		t.Fatalf("open: %d", status)
	}
	waitForIndexReady(t, manager)

	var content struct {
		Results []struct {
			File struct {
				Path string `json:"path"`
			} `json:"file"`
		} `json:"results"`
	}
	if code := getJSON(t, ts.URL+"/api/v1/search/content?q=secret&limit=10", &content); code != http.StatusOK {
		t.Fatalf("search: %d", code)
	}
	for _, result := range content.Results {
		if result.File.Path == "escape.txt" {
			t.Fatalf("symlink content leaked: %+v", result)
		}
	}
}

func TestV1DeletedFileLeavesSearchAndNoProjectWrites(t *testing.T) {
	ts, manager, root := newProjectAPI(t)
	writeProjectFile(t, root, "notes.txt", "alpha needle\n")
	writeProjectFile(t, root, "server.go", "package demo\nfunc Exported() {}\n")
	pick, err := manager.RegisterPickedPath(root)
	if err != nil {
		t.Fatal(err)
	}
	if status := postJSON(t, ts.URL+"/api/v1/projects/open", `{"token":"`+pick.Token+`"}`, nil); status != http.StatusOK {
		t.Fatalf("open: %d", status)
	}
	waitForIndexReady(t, manager)

	before := projectTree(t, root)
	if err := os.Remove(filepath.Join(root, "notes.txt")); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Refresh(t.Context()); err != nil {
		t.Fatal(err)
	}
	waitForIndexReady(t, manager)

	var content struct {
		Total   int `json:"total"`
		Results []struct {
			File struct {
				Path string `json:"path"`
			} `json:"file"`
		} `json:"results"`
	}
	if code := getJSON(t, ts.URL+"/api/v1/search/content?q=needle&limit=10", &content); code != http.StatusOK {
		t.Fatalf("search: %d", code)
	}
	if content.Total != 0 || len(content.Results) != 0 {
		t.Fatalf("deleted file still searchable: %+v", content)
	}

	var tree struct {
		Nodes []struct {
			ID   string `json:"id"`
			Path string `json:"path"`
			Type string `json:"type"`
		} `json:"nodes"`
	}
	if code := getJSON(t, ts.URL+"/api/v1/tree", &tree); code != http.StatusOK {
		t.Fatalf("tree: %d", code)
	}
	for _, node := range tree.Nodes {
		if strings.Contains(node.Path, root) || strings.Contains(node.Path, `:\`) {
			t.Fatalf("absolute path leaked: %+v", node)
		}
		if node.Type == "file" && node.Path == "server.go" {
			var symbols struct {
				Symbols []struct {
					Name string `json:"name"`
				} `json:"symbols"`
			}
			if code := getJSON(t, ts.URL+"/api/v1/files/"+node.ID+"/symbols", &symbols); code != http.StatusOK {
				t.Fatalf("symbols: %d", code)
			}
			if len(symbols.Symbols) != 1 || symbols.Symbols[0].Name != "Exported" {
				t.Fatalf("symbols: %+v", symbols)
			}
		}
	}

	after := projectTree(t, root)
	if len(after) != len(before)-1 {
		t.Fatalf("project tree changed unexpectedly: before=%v after=%v", before, after)
	}
}

func projectTree(t *testing.T, root string) []string {
	t.Helper()
	var entries []string
	err := filepath.Walk(root, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		relative, relErr := filepath.Rel(root, path)
		if relErr != nil {
			return relErr
		}
		entries = append(entries, relative)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	sort.Strings(entries)
	return entries
}
