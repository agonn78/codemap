package search

import (
	"context"
	"io"
	"log/slog"
	"path/filepath"
	"strings"
	"testing"
)

func newTestIndex(t *testing.T) (*Index, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "index.db")
	index, err := Open(path, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = index.Close() })
	return index, path
}

func doc(id, path, name, content string) Document {
	return Document{
		ProjectID: "p1", FileID: id, Path: path, Name: name, Extension: ".ts",
		Language: "TypeScript", Size: int64(len(content)), ModifiedAt: "2026-01-01T00:00:00Z",
		MTimeNS: 1234, Content: content,
	}
}

func TestFTSSearchSnippetsFiltersAndIncremental(t *testing.T) {
	index, _ := newTestIndex(t)
	ctx := context.Background()
	docs := []Document{
		doc("f1", "src/main.ts", "main.ts", "const hello = 1;\n// hello world\nexport default hello;\n"),
		doc("f2", "docs/guide.md", "guide.md", "A guide about hello and maps.\nSecond line.\n"),
		doc("f3", "src/util.py", "util.py", "def helper():\n    return 'hello'\n"),
	}
	docs[1].Extension = ".md"
	docs[1].Language = "Markdown"
	docs[2].Extension = ".py"
	docs[2].Language = "Python"
	if err := index.UpsertBatch(ctx, docs); err != nil {
		t.Fatal(err)
	}

	result, err := index.Search(ctx, "p1", "hello", Options{})
	if err != nil {
		t.Fatal(err)
	}
	if result.Total != 3 || len(result.Results) != 3 {
		t.Fatalf("unexpected results: %+v", result)
	}
	foundSnippet := false
	for _, hit := range result.Results {
		if hit.FileID == "f1" {
			foundSnippet = strings.Contains(hit.Snippet, "[[hello]]")
			if hit.Line != 1 && hit.Line != 2 {
				t.Fatalf("unexpected line: %d", hit.Line)
			}
		}
	}
	if !foundSnippet {
		t.Fatalf("snippet marker missing: %+v", result.Results)
	}

	ext, err := index.Search(ctx, "p1", "hello", Options{Ext: ".py"})
	if err != nil || len(ext.Results) != 1 || ext.Results[0].FileID != "f3" {
		t.Fatalf("ext filter: %+v %v", ext, err)
	}
	lang, err := index.Search(ctx, "p1", "hello", Options{Language: "Markdown"})
	if err != nil || len(lang.Results) != 1 || lang.Results[0].FileID != "f2" {
		t.Fatalf("language filter: %+v %v", lang, err)
	}
	folder, err := index.Search(ctx, "p1", "hello", Options{Folder: "src"})
	if err != nil || len(folder.Results) != 2 {
		t.Fatalf("folder filter: %+v %v", folder, err)
	}

	if err := index.Upsert(ctx, doc("f1", "src/main.ts", "main.ts", "const goodbye = 2;\n")); err != nil {
		t.Fatal(err)
	}
	old, err := index.Search(ctx, "p1", "hello", Options{Ext: ".ts"})
	if err != nil || len(old.Results) != 0 {
		t.Fatalf("old content still indexed: %+v %v", old, err)
	}
	newResult, err := index.Search(ctx, "p1", "goodbye", Options{})
	if err != nil || len(newResult.Results) != 1 {
		t.Fatalf("updated content missing: %+v %v", newResult, err)
	}
	if err := index.Delete(ctx, "p1", "f1"); err != nil {
		t.Fatal(err)
	}
	deleted, err := index.Search(ctx, "p1", "goodbye", Options{})
	if err != nil || len(deleted.Results) != 0 {
		t.Fatalf("deleted content still indexed: %+v %v", deleted, err)
	}
}

func TestFTSRegexAndEscaping(t *testing.T) {
	index, _ := newTestIndex(t)
	ctx := context.Background()
	if err := index.Upsert(ctx, doc("f1", "src/a.ts", "a.ts", "const token = 'hello world';\nconst second = 42;\n")); err != nil {
		t.Fatal(err)
	}
	regex, err := index.Search(ctx, "p1", "hel+o\\s+world", Options{Regex: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(regex.Results) != 1 || regex.Results[0].Line != 1 || !strings.Contains(regex.Results[0].Snippet, "hello world") {
		t.Fatalf("unexpected regex result: %+v", regex)
	}
	if _, err := index.Search(ctx, "p1", "([", Options{Regex: true}); err == nil {
		t.Fatal("invalid regex accepted")
	}
	for _, query := range []string{"\"", "OR", "NEAR(", "*", "col:value", "-", "()", "hello OR world"} {
		if _, err := index.Search(ctx, "p1", query, Options{}); err != nil {
			t.Fatalf("query %q failed: %v", query, err)
		}
	}
}

func TestFTSPhraseAndPersistence(t *testing.T) {
	index, path := newTestIndex(t)
	ctx := context.Background()
	if err := index.Upsert(ctx, doc("f1", "a.ts", "a.ts", "hello wonderful world\nhello other world\n")); err != nil {
		t.Fatal(err)
	}
	phrase, err := index.Search(ctx, "p1", "\"hello wonderful\"", Options{})
	if err != nil || len(phrase.Results) != 1 {
		t.Fatalf("phrase search: %+v %v", phrase, err)
	}
	if err := index.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := Open(path, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	result, err := reopened.Search(ctx, "p1", "wonderful", Options{})
	if err != nil || len(result.Results) != 1 {
		t.Fatalf("persisted index: %+v %v", result, err)
	}
}

func TestFileUpToDateAndPrune(t *testing.T) {
	index, _ := newTestIndex(t)
	ctx := context.Background()
	if err := index.Upsert(ctx, doc("f1", "a.ts", "a.ts", "hello")); err != nil {
		t.Fatal(err)
	}
	upToDate, err := index.FileUpToDate(ctx, "p1", "f1", 5, 1234)
	if err != nil || !upToDate {
		t.Fatalf("expected up-to-date: %v %v", upToDate, err)
	}
	upToDate, err = index.FileUpToDate(ctx, "p1", "f1", 5, 9999)
	if err != nil || upToDate {
		t.Fatalf("expected stale: %v %v", upToDate, err)
	}
	removed, err := index.Prune(ctx, "p1", map[string]struct{}{"other": {}})
	if err != nil || removed != 1 {
		t.Fatalf("prune: %d %v", removed, err)
	}
	count, err := index.Count(ctx, "p1")
	if err != nil || count != 0 {
		t.Fatalf("count after prune: %d %v", count, err)
	}
}
