package project

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/codemap-dev/codemap/backend/internal/search"
	"github.com/codemap-dev/codemap/backend/internal/store"
)

func searchOptionsForTest() search.Options {
	return search.Options{Limit: 20}
}

func writeFile(t *testing.T, root, relative string, content []byte) {
	t.Helper()
	absolute := filepath.Join(root, filepath.FromSlash(relative))
	if err := os.MkdirAll(filepath.Dir(absolute), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(absolute, content, 0o644); err != nil {
		t.Fatal(err)
	}
}

func buildSampleTree(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	writeFile(t, root, "README.md", []byte("# Demo\n"))
	writeFile(t, root, "src/main.go", []byte("package main\nfunc main() {}\n"))
	writeFile(t, root, "src/util/helper.go", []byte("package util\n"))
	writeFile(t, root, "src/app.ts", []byte("export const answer = 42;\n"))
	writeFile(t, root, "docs/guide.md", []byte("# Guide\n"))
	writeFile(t, root, "notes.log", []byte("excluded custom pattern\n"))
	writeFile(t, root, "scratch.tmp", []byte("temporary\n"))
	writeFile(t, root, "node_modules/pkg/index.js", []byte("ignored\n"))
	writeFile(t, root, "dist/out.js", []byte("ignored\n"))
	writeFile(t, root, ".git/config", []byte("ignored\n"))
	writeFile(t, root, "empty/.keep", []byte(""))
	return root
}

func newTestManager(t *testing.T) (*Manager, *store.Store) {
	t.Helper()
	db, err := store.Open(filepath.Join(t.TempDir(), "codemap.db"))
	if err != nil {
		t.Fatal(err)
	}
	manager := NewManager(context.Background(), db, nil, nil, ManagerOptions{
		MaxNodes:          10_000,
		MaxDepth:          32,
		ContentChunkBytes: 64,
	})
	t.Cleanup(func() {
		manager.Close()
		_ = db.Close()
	})
	return manager, db
}

func TestScanRecursiveExclusionsAndStats(t *testing.T) {
	root := buildSampleTree(t)
	exclusions, err := NewExclusions([]string{"*.log"})
	if err != nil {
		t.Fatal(err)
	}
	result, err := Scan(context.Background(), ScanOptions{
		Root: root, Exclusions: exclusions, MaxNodes: 10_000, MaxDepth: 32,
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, excluded := range []string{"notes.log", "scratch.tmp", "node_modules/pkg/index.js", "dist/out.js", ".git/config"} {
		if _, ok := result.ByPath[excluded]; ok {
			t.Fatalf("path should be excluded: %s", excluded)
		}
	}
	for _, expected := range []string{"README.md", "src/main.go", "src/util/helper.go", "docs/guide.md", "empty/.keep"} {
		if _, ok := result.ByPath[expected]; !ok {
			t.Fatalf("missing expected path: %s", expected)
		}
	}
	if result.Files != 6 {
		t.Fatalf("files: got %d, want 6", result.Files)
	}
	if result.Folders != 5 {
		t.Fatalf("folders: got %d, want 5", result.Folders)
	}
	if result.MaxDepth != 3 {
		t.Fatalf("max depth: got %d", result.MaxDepth)
	}
	rootNode := result.ByPath[""]
	if rootNode == nil || rootNode.Stats == nil {
		t.Fatal("root stats missing")
	}
	if rootNode.Stats.Files != 6 || rootNode.Stats.TotalBytes <= 0 {
		t.Fatalf("unexpected root stats: %+v", rootNode.Stats)
	}
	mainNode := result.ByPath["src/main.go"]
	if mainNode.Kind != KindGo || mainNode.Language != "Go" || mainNode.Extension != ".go" {
		t.Fatalf("unexpected Go metadata: %+v", mainNode)
	}
	if mainNode.ModifiedAt == "" {
		t.Fatal("modifiedAt missing")
	}
}

func TestScanIDsAreStable(t *testing.T) {
	root := buildSampleTree(t)
	exclusions, _ := NewExclusions(nil)
	first, err := Scan(context.Background(), ScanOptions{Root: root, Exclusions: exclusions, MaxNodes: 1000, MaxDepth: 32})
	if err != nil {
		t.Fatal(err)
	}
	second, err := Scan(context.Background(), ScanOptions{Root: root, Exclusions: exclusions, MaxNodes: 1000, MaxDepth: 32})
	if err != nil {
		t.Fatal(err)
	}
	if len(first.Nodes) != len(second.Nodes) {
		t.Fatalf("node count changed: %d vs %d", len(first.Nodes), len(second.Nodes))
	}
	for index := range first.Nodes {
		a, b := first.Nodes[index], second.Nodes[index]
		if a.ID != b.ID || a.Path != b.Path {
			t.Fatalf("unstable node at %d: %+v vs %+v", index, a, b)
		}
	}
}

func TestScanHonorsLimits(t *testing.T) {
	root := buildSampleTree(t)
	exclusions, _ := NewExclusions(nil)
	result, err := Scan(context.Background(), ScanOptions{Root: root, Exclusions: exclusions, MaxNodes: 2, MaxDepth: 32})
	if err != nil {
		t.Fatal(err)
	}
	if !result.Truncated {
		t.Fatal("expected truncated result")
	}
	if len(result.Nodes) > 2 {
		t.Fatalf("too many nodes: %d", len(result.Nodes))
	}
	if len(result.Warnings) == 0 {
		t.Fatal("expected a warning")
	}
}

func TestValidateRelativeRejectsTraversalAndAbsolutePaths(t *testing.T) {
	valid := []string{"README.md", "src/main.go", "a/b/c.txt"}
	for _, value := range valid {
		if err := ValidateRelative(value); err != nil {
			t.Fatalf("valid path rejected %q: %v", value, err)
		}
	}
	invalid := []string{"", ".", "..", "../secret", "src/../../secret", "/etc/passwd", "C:/Windows/win.ini", "c:/tmp/x", "src\\main.go", "src//main.go", "a/./b"}
	for _, value := range invalid {
		if err := ValidateRelative(value); err == nil {
			t.Fatalf("invalid path accepted %q", value)
		}
	}
	if runtime.GOOS != "windows" {
		// A colon is a legal POSIX filename character; only drive-absolute
		// prefixes are rejected on Unix.
		if err := ValidateRelative("C:notes.txt"); err != nil {
			t.Fatalf("valid POSIX name rejected %q: %v", "C:notes.txt", err)
		}
	}
}

func TestSecureResolveAndSymlinks(t *testing.T) {
	parent := t.TempDir()
	root := filepath.Join(parent, "root")
	if err := os.MkdirAll(filepath.Join(root, "src"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "src", "file.txt"), []byte("ok"), 0o644); err != nil {
		t.Fatal(err)
	}
	resolved, err := SecureResolve(root, "src/file.txt")
	if err != nil {
		t.Fatalf("valid file rejected: %v", err)
	}
	if !strings.HasSuffix(filepath.ToSlash(resolved), "src/file.txt") {
		t.Fatalf("unexpected resolved path: %s", resolved)
	}
	if _, err := SecureResolve(root, "../outside.txt"); err == nil {
		t.Fatal("traversal accepted")
	}
	if _, err := SecureResolve(root, filepath.Join(root, "src", "file.txt")); err == nil {
		t.Fatal("absolute path accepted")
	}

	outside := filepath.Join(parent, "outside")
	if err := os.MkdirAll(outside, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(outside, "secret.txt"), []byte("secret"), 0o644); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(root, "escape")
	if err := os.Symlink(outside, link); err == nil {
		if _, err := SecureResolve(root, "escape/secret.txt"); err == nil {
			t.Fatal("symlink escape accepted")
		}
		if runtime.GOOS == "windows" {
			// Windows may require privileges to create symlinks; only test when possible.
		}
	}
}

func TestSecureResolveAcceptsSymlinkedRoot(t *testing.T) {
	parent := t.TempDir()
	realRoot := filepath.Join(parent, "real-root")
	if err := os.MkdirAll(filepath.Join(realRoot, "src"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(realRoot, "src", "file.txt"), []byte("ok"), 0o644); err != nil {
		t.Fatal(err)
	}
	linkRoot := filepath.Join(parent, "linked-root")
	if err := os.Symlink(realRoot, linkRoot); err != nil {
		t.Skipf("symlinks unavailable: %v", err)
	}
	// The root may itself resolve elsewhere (/var -> /private/var on macOS,
	// short names or junctions on Windows); that must not reject valid files.
	resolved, err := SecureResolve(linkRoot, "src/file.txt")
	if err != nil {
		t.Fatalf("valid file under symlinked root rejected: %v", err)
	}
	if !strings.HasSuffix(filepath.ToSlash(resolved), "src/file.txt") {
		t.Fatalf("unexpected resolved path: %s", resolved)
	}
}

func TestContentTextBinaryLargeAndDeleted(t *testing.T) {
	root := t.TempDir()
	writeFile(t, root, "hello.txt", []byte("hello\nworld\n"))
	writeFile(t, root, "binary.dat", []byte{0x00, 0x01, 0x02, 0x03})
	writeFile(t, root, "image.png", []byte("not really an image"))
	writeFile(t, root, "invalid.txt", []byte{0xFF, 0xFE, 0x00})
	writeFile(t, root, "bom.txt", []byte{0xEF, 0xBB, 0xBF, 'h', 'i'})
	large := strings.Repeat("0123456789abcdef", 16)
	writeFile(t, root, "large.txt", []byte(large))

	manager, _ := newTestManager(t)
	if _, err := manager.OpenPath(context.Background(), root, []string{"*.log"}); err != nil {
		t.Fatal(err)
	}
	manager.mu.RLock()
	active := manager.active
	manager.mu.RUnlock()
	if active == nil {
		t.Fatal("no active snapshot")
	}
	content, err := manager.Content(context.Background(), active.ByPath["hello.txt"].ID, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	if content.Binary || content.Content != "hello\nworld\n" || content.LineCount != 3 {
		t.Fatalf("unexpected text content: %+v", content)
	}
	if content := mustContent(t, manager, active.ByPath["binary.dat"].ID); !content.Binary {
		t.Fatal("NUL file should be binary")
	}
	if content := mustContent(t, manager, active.ByPath["image.png"].ID); !content.Binary {
		t.Fatal("known binary extension should be binary")
	}
	if content := mustContent(t, manager, active.ByPath["invalid.txt"].ID); !content.Binary {
		t.Fatal("invalid UTF-8 should be binary")
	}
	if content := mustContent(t, manager, active.ByPath["bom.txt"].ID); content.Content != "hi" {
		t.Fatalf("BOM not stripped: %q", content.Content)
	}

	joined := ""
	offset := int64(0)
	for {
		part, err := manager.Content(context.Background(), active.ByPath["large.txt"].ID, offset, 64)
		if err != nil {
			t.Fatal(err)
		}
		if part.Binary {
			t.Fatal("large text marked binary")
		}
		joined += part.Content
		if !part.Truncated {
			break
		}
		if part.NextOffset == nil || *part.NextOffset <= offset {
			t.Fatal("invalid next offset")
		}
		offset = *part.NextOffset
	}
	if joined != large {
		t.Fatalf("progressive read mismatch: got %d bytes, want %d", len(joined), len(large))
	}

	file := active.ByPath["hello.txt"]
	if err := os.Remove(filepath.Join(root, "hello.txt")); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Content(context.Background(), file.ID, 0, 0); !errors.Is(err, ErrNotFound) {
		t.Fatalf("deleted file content: got %v", err)
	}
}

func mustContent(t *testing.T, manager *Manager, id string) *ContentResponse {
	t.Helper()
	content, err := manager.Content(context.Background(), id, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	return content
}

func TestSearchByNamePathAndExtension(t *testing.T) {
	root := buildSampleTree(t)
	manager, _ := newTestManager(t)
	if _, err := manager.OpenPath(context.Background(), root, []string{"*.log"}); err != nil {
		t.Fatal(err)
	}
	response, err := manager.Search("MAIN", "", 0, 50)
	if err != nil {
		t.Fatal(err)
	}
	if len(response.Results) != 1 || response.Results[0].Path != "src/main.go" {
		t.Fatalf("unexpected name search: %+v", response.Results)
	}
	ext, err := manager.Search("src", ".go", 0, 50)
	if err != nil {
		t.Fatal(err)
	}
	if len(ext.Results) != 2 {
		t.Fatalf("unexpected ext search: %+v", ext.Results)
	}
	foundMain := false
	for _, result := range ext.Results {
		if result.Path == "src/main.go" {
			foundMain = true
		}
	}
	if !foundMain {
		t.Fatalf("main.go missing from ext search: %+v", ext.Results)
	}
	folder, err := manager.Search("UTIL", "", 0, 50)
	if err != nil {
		t.Fatal(err)
	}
	foundFolder := false
	for _, result := range folder.Results {
		if result.Type == "folder" && result.Path == "src/util" {
			foundFolder = true
		}
	}
	if !foundFolder {
		t.Fatalf("folder missing from search: %+v", folder.Results)
	}
}

func TestManagerOpenPersistTokensAndExclusions(t *testing.T) {
	root := buildSampleTree(t)
	manager, db := newTestManager(t)
	token, err := manager.RegisterPickedPath(root)
	if err != nil {
		t.Fatal(err)
	}
	if token.Token == "" || token.Path == "" {
		t.Fatalf("invalid pick result: %+v", token)
	}
	summary, err := manager.OpenToken(context.Background(), token.Token)
	if err != nil {
		t.Fatal(err)
	}
	if summary.Files != 7 {
		t.Fatalf("unexpected files with default exclusions: %d", summary.Files)
	}
	if _, err := manager.OpenToken(context.Background(), token.Token); !errors.Is(err, ErrToken) {
		t.Fatalf("token should be single use: %v", err)
	}
	if _, err := manager.OpenToken(context.Background(), "bad"); !errors.Is(err, ErrToken) {
		t.Fatalf("bad token accepted: %v", err)
	}

	refreshed, err := manager.SetExclusions(context.Background(), summary.ID, []string{"*.log", "src/app.ts"})
	if err != nil {
		t.Fatal(err)
	}
	if refreshed.Files != 5 {
		t.Fatalf("custom exclusions not applied: %d files", refreshed.Files)
	}
	manager.mu.RLock()
	_, excludedStillPresent := manager.active.ByPath["src/app.ts"]
	manager.mu.RUnlock()
	if excludedStillPresent {
		t.Fatal("custom excluded file still present")
	}

	projects, err := manager.Projects(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if projects.Active == nil || len(projects.Projects) != 1 || projects.Projects[0].ID != summary.ID {
		t.Fatalf("project not persisted: %+v", projects)
	}

	records, err := db.ListProjects(context.Background(), 10)
	if err != nil || len(records) != 1 {
		t.Fatalf("store projects: %v %+v", err, records)
	}
	var exclusions []string
	if err := json.Unmarshal([]byte(records[0].ExclusionsJSON), &exclusions); err != nil {
		t.Fatal(err)
	}
	if len(exclusions) != 2 {
		t.Fatalf("exclusions not persisted: %+v", exclusions)
	}

	second := NewManager(context.Background(), db, nil, nil, ManagerOptions{})
	t.Cleanup(second.Close)
	opened, err := second.OpenByID(context.Background(), summary.ID)
	if err != nil {
		t.Fatal(err)
	}
	if opened.Files != 5 {
		t.Fatalf("reopened project ignored exclusions: %d", opened.Files)
	}
}

func TestRefreshAndMetadataUpdate(t *testing.T) {
	root := buildSampleTree(t)
	manager, _ := newTestManager(t)
	summary, err := manager.OpenPath(context.Background(), root, nil)
	if err != nil {
		t.Fatal(err)
	}
	manager.mu.RLock()
	mainNode := manager.active.ByPath["src/main.go"]
	manager.mu.RUnlock()
	if mainNode == nil {
		t.Fatal("main.go missing")
	}
	oldID := mainNode.ID
	newContent := []byte("package main\n// updated and longer\nfunc main() {}\n")
	writeFile(t, root, "src/main.go", newContent)
	updated, err := manager.updateFileMetadata(summary.ID, "src/main.go")
	if err != nil {
		t.Fatal(err)
	}
	if updated.Size != int64(len(newContent)) || updated.ID != oldID {
		t.Fatalf("metadata not updated: %+v", updated)
	}
	manager.mu.RLock()
	totalBytes := manager.active.Summary.TotalBytes
	manager.mu.RUnlock()
	if totalBytes < summary.TotalBytes {
		t.Fatal("total bytes did not grow")
	}

	writeFile(t, root, "src/new.ts", []byte("export const x = 1;\n"))
	refreshed, err := manager.Refresh(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if refreshed.Files != summary.Files+1 {
		t.Fatalf("refresh files: got %d, want %d", refreshed.Files, summary.Files+1)
	}
	manager.mu.RLock()
	newFilePresent := manager.active.ByPath["src/new.ts"] != nil
	mainID := ""
	if node := manager.active.ByPath["src/main.go"]; node != nil {
		mainID = node.ID
	}
	manager.mu.RUnlock()
	if !newFilePresent {
		t.Fatal("new file not discovered")
	}
	if mainID != oldID {
		t.Fatal("existing ID changed after refresh")
	}
}

func waitFor(t *testing.T, timeout time.Duration, condition func() bool) bool {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if condition() {
			return true
		}
		time.Sleep(50 * time.Millisecond)
	}
	return false
}

func TestNodeZeroSizeSerialization(t *testing.T) {
	encoded, err := json.Marshal(Node{ID: "f_1", Type: "file", Name: "empty.ts", Path: "empty.ts", Size: 0})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(encoded), "\"size\":0") {
		t.Fatalf("zero size omitted from JSON: %s", encoded)
	}
}

func TestContentIndexingAndIncrementalReindex(t *testing.T) {
	root := t.TempDir()
	writeFile(t, root, "notes.txt", []byte("first needle line\nsecond line\n"))
	writeFile(t, root, "ignored.png", []byte("not text"))
	manager, _ := newTestManager(t)
	if _, err := manager.OpenPath(context.Background(), root, nil); err != nil {
		t.Fatal(err)
	}
	ready := waitFor(t, 10*time.Second, func() bool {
		return manager.SearchStatus().State == "ready"
	})
	if !ready {
		t.Fatalf("index not ready: %+v", manager.SearchStatus())
	}
	result, err := manager.SearchContent(context.Background(), "needle", searchOptionsForTest())
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Results) != 1 || result.Results[0].Node.Path != "notes.txt" {
		t.Fatalf("content search: %+v", result)
	}
	if result.Results[0].Line != 1 || !strings.Contains(result.Results[0].Snippet, "needle") {
		t.Fatalf("snippet/line: %+v", result.Results[0])
	}
	if result.Status.State != "ready" {
		t.Fatalf("index status: %+v", result.Status)
	}

	writeFile(t, root, "notes.txt", []byte("replacement token\n"))
	if _, err := manager.Refresh(context.Background()); err != nil {
		t.Fatal(err)
	}
	// scheduleIndex publishes "indexing" synchronously, so this cannot observe
	// the previous ready status.
	ready = waitFor(t, 10*time.Second, func() bool {
		status := manager.SearchStatus()
		return status.State == "ready" && status.Indexed >= 1
	})
	if !ready {
		t.Fatalf("index not ready after refresh: %+v", manager.SearchStatus())
	}
	old, err := manager.SearchContent(context.Background(), "needle", searchOptionsForTest())
	if err != nil || len(old.Results) != 0 {
		t.Fatalf("old content remains: %+v %v", old, err)
	}
	updated, err := manager.SearchContent(context.Background(), "replacement", searchOptionsForTest())
	if err != nil || len(updated.Results) != 1 {
		t.Fatalf("new content missing: %+v %v", updated, err)
	}
	if updated.Results[0].Node.Size != int64(len("replacement token\n")) {
		t.Fatalf("updated metadata: %+v", updated.Results[0].Node)
	}

	if _, err := manager.RebuildSearch(context.Background()); err != nil {
		t.Fatal(err)
	}
	ready = waitFor(t, 10*time.Second, func() bool {
		return manager.SearchStatus().State == "ready"
	})
	if !ready {
		t.Fatal("rebuild did not finish")
	}
	again, err := manager.SearchContent(context.Background(), "replacement", searchOptionsForTest())
	if err != nil || len(again.Results) != 1 {
		t.Fatalf("rebuilt search: %+v %v", again, err)
	}
}

func TestOpenRootedRejectsTraversal(t *testing.T) {
	root := t.TempDir()
	writeFile(t, root, "inside.txt", []byte("hello"))
	file, err := openRooted(root, "inside.txt")
	if err != nil {
		t.Fatal(err)
	}
	file.Close()
	if _, err := openRooted(root, "../escape.txt"); err == nil {
		t.Fatal("traversal accepted")
	}
	if _, err := openRooted(root, "/absolute.txt"); err == nil {
		t.Fatal("absolute path accepted")
	}
	if _, err := openRooted(root, "missing.txt"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("missing file: %v", err)
	}
}

func TestIndexRemovesStaleContentWhenFileBecomesBinary(t *testing.T) {
	root := t.TempDir()
	writeFile(t, root, "notes.txt", []byte("stale needle text\n"))
	manager, _ := newTestManager(t)
	if _, err := manager.OpenPath(context.Background(), root, nil); err != nil {
		t.Fatal(err)
	}
	if !waitFor(t, 10*time.Second, func() bool { return manager.SearchStatus().State == "ready" }) {
		t.Fatal("index not ready")
	}
	found, err := manager.SearchContent(context.Background(), "stale", searchOptionsForTest())
	if err != nil || len(found.Results) != 1 {
		t.Fatalf("initial search: %+v %v", found, err)
	}
	writeFile(t, root, "notes.txt", []byte{0x00, 0x01, 0x02, 0x03})
	if _, err := manager.Refresh(context.Background()); err != nil {
		t.Fatal(err)
	}
	if !waitFor(t, 10*time.Second, func() bool {
		return manager.SearchStatus().State == "ready"
	}) {
		t.Fatalf("index not ready after binary transition: %+v", manager.SearchStatus())
	}
	after, err := manager.SearchContent(context.Background(), "stale", searchOptionsForTest())
	if err != nil {
		t.Fatal(err)
	}
	if len(after.Results) != 0 {
		t.Fatalf("stale content still searchable: %+v", after)
	}
}

func TestWatcherStructuralRefresh(t *testing.T) {
	if testing.Short() {
		t.Skip("filesystem watcher test")
	}
	root := t.TempDir()
	writeFile(t, root, "initial.txt", []byte("initial"))
	manager, _ := newTestManager(t)
	if _, err := manager.OpenPath(context.Background(), root, nil); err != nil {
		t.Fatal(err)
	}
	writeFile(t, root, "created.ts", []byte("export const created = true;\n"))
	ok := waitFor(t, 8*time.Second, func() bool {
		manager.mu.RLock()
		defer manager.mu.RUnlock()
		return manager.active != nil && manager.active.ByPath["created.ts"] != nil
	})
	if !ok {
		t.Fatal("watcher did not discover a created file")
	}
}

func TestWatcherUpdatesMetadataWithoutFullRefresh(t *testing.T) {
	if testing.Short() {
		t.Skip("filesystem watcher test")
	}
	root := t.TempDir()
	writeFile(t, root, "watched.txt", []byte("one"))
	manager, _ := newTestManager(t)
	summary, err := manager.OpenPath(context.Background(), root, nil)
	if err != nil {
		t.Fatal(err)
	}
	manager.mu.RLock()
	node := manager.active.ByPath["watched.txt"]
	manager.mu.RUnlock()
	if node == nil {
		t.Fatal("watched file missing")
	}
	initialRevision := manager.Revision()
	writeFile(t, root, "watched.txt", []byte("updated content, longer"))
	ok := waitFor(t, 6*time.Second, func() bool {
		manager.mu.RLock()
		defer manager.mu.RUnlock()
		current := manager.active.ByPath["watched.txt"]
		return current != nil && current.Size == int64(len("updated content, longer"))
	})
	if !ok {
		t.Fatalf("watcher did not update metadata for %s (revision %d)", node.Path, initialRevision)
	}
	if manager.Revision() <= initialRevision {
		t.Fatal("revision did not increase")
	}
	_ = summary
}
