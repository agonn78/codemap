package intel

import (
	"context"
	"database/sql"
	"io"
	"log/slog"
	"testing"

	_ "modernc.org/sqlite"
)

const goSample = `package demo

import (
	"fmt"
	"strings"
)

const Answer = 42

type Server struct {
	Name string
}

type Handler interface {
	Serve()
}

func NewServer(name string) *Server {
	return &Server{Name: strings.TrimSpace(name)}
}

func (s *Server) Serve() {
	fmt.Println(s.Name)
}
`

func TestAnalyzeGoIsExact(t *testing.T) {
	analysis := Analyze("f1", "server.go", "Go", goSample)
	if len(analysis.Imports) != 2 || analysis.Imports[0].Specifier != "fmt" {
		t.Fatalf("imports: %+v", analysis.Imports)
	}
	if analysis.Imports[0].Method != "go-ast" || analysis.Imports[0].Confidence < 0.9 {
		t.Fatalf("import confidence: %+v", analysis.Imports[0])
	}
	want := map[string]struct {
		kind      string
		line      int
		container string
	}{
		"Answer":    {"const", 8, ""},
		"Server":    {"struct", 10, ""},
		"Handler":   {"interface", 14, ""},
		"NewServer": {"function", 18, ""},
		"Serve":     {"method", 22, "Server"},
	}
	if len(analysis.Symbols) != len(want) {
		t.Fatalf("symbols: %+v", analysis.Symbols)
	}
	for _, symbol := range analysis.Symbols {
		expected, ok := want[symbol.Name]
		if !ok {
			t.Fatalf("unexpected symbol %q", symbol.Name)
		}
		if symbol.Kind != expected.kind || symbol.Line != expected.line || symbol.Container != expected.container {
			t.Fatalf("symbol %q: %+v, want %+v", symbol.Name, symbol, expected)
		}
		if symbol.Method != "go-ast" || symbol.Confidence < 0.9 {
			t.Fatalf("symbol provenance: %+v", symbol)
		}
	}
}

func TestAnalyzeGoSyntaxErrorIsEmpty(t *testing.T) {
	analysis := Analyze("f1", "broken.go", "Go", "package demo\nfunc (")
	if len(analysis.Symbols) != 0 || len(analysis.Imports) != 0 {
		t.Fatalf("expected no output: %+v", analysis)
	}
}

func TestAnalyzeTypeScriptLexical(t *testing.T) {
	content := `import { readFile } from "node:fs";
import local from "./local";
const dynamic = 1;

export interface Options {
  path: string;
}

export class Loader {
  load(): void {}
}

export async function run(): Promise<void> {}
`
	analysis := Analyze("f2", "src/loader.ts", "TypeScript", content)
	if len(analysis.Imports) != 2 || analysis.Imports[1].Specifier != "./local" {
		t.Fatalf("imports: %+v", analysis.Imports)
	}
	names := map[string]string{}
	for _, symbol := range analysis.Symbols {
		names[symbol.Name] = symbol.Kind
		if symbol.Method != "lexical" || symbol.Confidence > 0.7 {
			t.Fatalf("provenance: %+v", symbol)
		}
	}
	for name, kind := range map[string]string{"Options": "interface", "Loader": "class", "run": "function", "dynamic": "const"} {
		if names[name] != kind {
			t.Fatalf("symbol %q: got %q want %q (%+v)", name, names[name], kind, analysis.Symbols)
		}
	}
}

func TestAnalyzePythonContainers(t *testing.T) {
	content := `import os
from .models import User


class Service:
    def run(self):
        return 1

    async def stop(self):
        pass


def main():
    return Service()
`
	analysis := Analyze("f3", "app/service.py", "Python", content)
	kinds := map[string]string{}
	containers := map[string]string{}
	for _, symbol := range analysis.Symbols {
		kinds[symbol.Name] = symbol.Kind
		containers[symbol.Name] = symbol.Container
	}
	if kinds["Service"] != "class" || kinds["run"] != "method" || kinds["main"] != "function" {
		t.Fatalf("kinds: %+v", kinds)
	}
	if containers["run"] != "Service" || containers["main"] != "" {
		t.Fatalf("containers: %+v", containers)
	}
	if len(analysis.Imports) != 2 || analysis.Imports[1].Specifier != ".models" {
		t.Fatalf("imports: %+v", analysis.Imports)
	}
}

func TestResolveImportsAndGraph(t *testing.T) {
	files := []FileRef{
		{ID: "f_main", Path: "src/main.ts", Language: "TypeScript"},
		{ID: "f_local", Path: "src/local.ts", Language: "TypeScript"},
		{ID: "f_index", Path: "src/lib/index.ts", Language: "TypeScript"},
		{ID: "f_py", Path: "app/service.py", Language: "Python"},
		{ID: "f_go", Path: "internal/project/manager.go", Language: "Go"},
		{ID: "f_gomain", Path: "cmd/codemap/main.go", Language: "Go"},
	}
	entries := []StoredImport{
		{FileID: "f_main", Path: "src/main.ts", Import: Import{Specifier: "./local", Kind: "import", Line: 1, Method: "lexical", Confidence: 0.6}},
		{FileID: "f_main", Path: "src/main.ts", Import: Import{Specifier: "./lib", Kind: "import", Line: 2, Method: "lexical", Confidence: 0.6}},
		{FileID: "f_main", Path: "src/main.ts", Import: Import{Specifier: "react", Kind: "import", Line: 3, Method: "lexical", Confidence: 0.6}},
		{FileID: "f_py", Path: "app/service.py", Import: Import{Specifier: ".models", Kind: "from", Line: 1, Method: "indentation", Confidence: 0.8}},
		{FileID: "f_gomain", Path: "cmd/codemap/main.go", Import: Import{Specifier: "github.com/codemap-dev/codemap/backend/internal/project", Kind: "import", Line: 4, Method: "go-ast", Confidence: 0.98}},
	}
	dependencies := ResolveImports(files, entries)
	bySpecifier := map[string]Dependency{}
	for _, dependency := range dependencies {
		bySpecifier[dependency.FromFileID+"|"+dependency.Specifier] = dependency
	}
	local := bySpecifier["f_main|./local"]
	if !local.Resolved || local.ToFileID != "f_local" || local.ToPath != "src/local.ts" {
		t.Fatalf("relative resolution: %+v", local)
	}
	indexed := bySpecifier["f_main|./lib"]
	if !indexed.Resolved || indexed.ToFileID != "f_index" {
		t.Fatalf("index resolution: %+v", indexed)
	}
	external := bySpecifier["f_main|react"]
	if external.Resolved || !external.External || external.TargetKind != "external" {
		t.Fatalf("external: %+v", external)
	}
	goPackage := bySpecifier["f_gomain|github.com/codemap-dev/codemap/backend/internal/project"]
	if goPackage.TargetKind != "package" || goPackage.ToPath != "internal/project" {
		t.Fatalf("go package: %+v", goPackage)
	}

	graph := BuildGraph(files, entries, "f_main", "out", 2)
	if graph.Focus != "file:f_main" || len(graph.Nodes) == 0 || len(graph.Edges) == 0 {
		t.Fatalf("graph: %+v", graph)
	}
	seen := map[string]bool{}
	for _, node := range graph.Nodes {
		seen[node.ID] = true
	}
	if !seen["file:f_local"] || !seen["file:f_index"] {
		t.Fatalf("graph nodes: %+v", graph.Nodes)
	}
	truncated := BuildGraph(files, entries, "f_main", "out", 4)
	if truncated.Truncated {
		t.Fatalf("unexpected truncation: %+v", truncated)
	}
}

func TestStoreBatchAndSymbolSearch(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	store, err := New(db)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	analysis := Analyze("f1", "server.go", "Go", goSample)
	if err := store.ReplaceBatch(ctx, "p1", []Analysis{analysis}); err != nil {
		t.Fatal(err)
	}
	hits, err := store.SearchSymbols(ctx, "p1", "server", 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(hits) == 0 || hits[0].Path != "server.go" {
		t.Fatalf("hits: %+v", hits)
	}
	upToDate, err := store.UpToDate(ctx, "p1", "f1", analysis.ContentHash, ParserVersion)
	if err != nil || !upToDate {
		t.Fatalf("up to date: %v %v", upToDate, err)
	}
	upToDate, err = store.UpToDate(ctx, "p1", "f1", analysis.ContentHash, "other-version")
	if err != nil || upToDate {
		t.Fatalf("parser version not honoured: %v %v", upToDate, err)
	}
	symbols, err := store.SymbolsForFile(ctx, "p1", "f1")
	if err != nil || len(symbols) != len(analysis.Symbols) {
		t.Fatalf("stored symbols: %+v %v", symbols, err)
	}
	if err := store.Prune(ctx, "p1", map[string]struct{}{"other": {}}); err != nil {
		t.Fatal(err)
	}
	count, err := store.CountSymbols(ctx, "p1")
	if err != nil || count != 0 {
		t.Fatalf("prune: %d %v", count, err)
	}
	_ = slog.New(slog.NewTextHandler(io.Discard, nil))
}
