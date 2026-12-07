package httpapi

import (
	"net/http"
	"strings"
	"testing"
)

func TestV1SymbolsAndDependencies(t *testing.T) {
	ts, manager, root := newProjectAPI(t)
	writeProjectFile(t, root, "server.go", `package demo

import "fmt"

type Server struct{ Name string }

func NewServer() *Server { return &Server{} }

func (s *Server) Serve() { fmt.Println(s.Name) }
`)
	writeProjectFile(t, root, "main.go", `package main

import "example.com/demo"

func main() { demo.NewServer() }
`)
	pick, err := manager.RegisterPickedPath(root)
	if err != nil {
		t.Fatal(err)
	}
	if status := postJSON(t, ts.URL+"/api/v1/projects/open", `{"token":"`+pick.Token+`"}`, nil); status != http.StatusOK {
		t.Fatalf("open: %d", status)
	}
	waitForIndexReady(t, manager)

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
	ids := map[string]string{}
	for _, node := range tree.Nodes {
		if node.Type == "file" {
			ids[node.Path] = node.ID
		}
	}
	serverID := ids["server.go"]
	if serverID == "" {
		t.Fatalf("server.go missing from tree: %+v", ids)
	}

	var symbols struct {
		FileID  string `json:"fileId"`
		Symbols []struct {
			Name       string  `json:"name"`
			Kind       string  `json:"kind"`
			Line       int     `json:"line"`
			Method     string  `json:"method"`
			Confidence float64 `json:"confidence"`
		} `json:"symbols"`
	}
	if code := getJSON(t, ts.URL+"/api/v1/files/"+serverID+"/symbols", &symbols); code != http.StatusOK {
		t.Fatalf("symbols: %d", code)
	}
	found := map[string]string{}
	for _, symbol := range symbols.Symbols {
		found[symbol.Name] = symbol.Kind
		if symbol.Method != "go-ast" || symbol.Confidence < 0.9 || symbol.Line <= 0 {
			t.Fatalf("symbol provenance: %+v", symbol)
		}
	}
	for name, kind := range map[string]string{"Server": "struct", "NewServer": "function", "Serve": "method"} {
		if found[name] != kind {
			t.Fatalf("symbol %q: got %q want %q (%+v)", name, found[name], kind, symbols.Symbols)
		}
	}

	var search struct {
		Total   int `json:"total"`
		Results []struct {
			Path   string `json:"path"`
			Symbol struct {
				Name string `json:"name"`
				Kind string `json:"kind"`
			} `json:"symbol"`
		} `json:"results"`
	}
	if code := getJSON(t, ts.URL+"/api/v1/symbols?q=Server&limit=10", &search); code != http.StatusOK {
		t.Fatalf("symbol search: %d", code)
	}
	if search.Total == 0 {
		t.Fatalf("symbol search empty")
	}
	for _, hit := range search.Results {
		if !strings.Contains(strings.ToLower(hit.Symbol.Name), "server") {
			t.Fatalf("unexpected hit: %+v", hit)
		}
	}

	var dependencies struct {
		Dependencies []struct {
			Specifier  string  `json:"specifier"`
			Resolved   bool    `json:"resolved"`
			External   bool    `json:"external"`
			TargetKind string  `json:"targetKind"`
			Confidence float64 `json:"confidence"`
		} `json:"dependencies"`
	}
	if code := getJSON(t, ts.URL+"/api/v1/files/"+serverID+"/dependencies", &dependencies); code != http.StatusOK {
		t.Fatalf("dependencies: %d", code)
	}
	if len(dependencies.Dependencies) != 1 || dependencies.Dependencies[0].Specifier != "fmt" {
		t.Fatalf("dependencies: %+v", dependencies)
	}

	var graph struct {
		Focus string `json:"focus"`
		Nodes []struct {
			ID   string `json:"id"`
			Kind string `json:"kind"`
		} `json:"nodes"`
		Edges []struct {
			Kind string `json:"kind"`
		} `json:"edges"`
		Truncated bool `json:"truncated"`
	}
	if code := getJSON(t, ts.URL+"/api/v1/graph/dependencies?focus="+serverID+"&depth=2&direction=both", &graph); code != http.StatusOK {
		t.Fatalf("graph: %d", code)
	}
	if graph.Focus != "file:"+serverID || len(graph.Nodes) == 0 || len(graph.Edges) == 0 {
		t.Fatalf("graph: %+v", graph)
	}

	if code := getJSON(t, ts.URL+"/api/v1/graph/dependencies?focus=x&depth=9", &graph); code != http.StatusBadRequest {
		t.Fatalf("invalid depth accepted: %d", code)
	}
	if code := getJSON(t, ts.URL+"/api/v1/graph/dependencies?focus=f_missing&depth=2", &graph); code != http.StatusNotFound {
		t.Fatalf("unknown focus: %d", code)
	}
	if code := getJSON(t, ts.URL+"/api/v1/graph/dependencies?focus="+strings.Repeat("a", 300), &graph); code != http.StatusBadRequest {
		t.Fatalf("oversized focus: %d", code)
	}
	if code := getJSON(t, ts.URL+"/api/v1/files/nope/symbols", &symbols); code != http.StatusNotFound {
		t.Fatalf("unknown file: %d", code)
	}
}
