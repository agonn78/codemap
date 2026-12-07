package gitinfo

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func requireGit(t *testing.T) {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git executable not installed")
	}
}

func canonicalTempDir(t *testing.T) string {
	t.Helper()
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatalf("resolve temp dir: %v", err)
	}
	return dir
}

func gitRun(t *testing.T, dir string, args ...string) string {
	t.Helper()
	command := exec.Command("git", append([]string{"-C", dir}, args...)...)
	command.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0", "LC_ALL=C", "LANG=C")
	output, err := command.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, output)
	}
	return string(output)
}

func newTestRepo(t *testing.T) string {
	t.Helper()
	requireGit(t)
	dir := canonicalTempDir(t)
	gitRun(t, dir, "init", "--quiet")
	gitRun(t, dir, "config", "user.name", "CodeMap Test")
	gitRun(t, dir, "config", "user.email", "codemap@example.invalid")
	gitRun(t, dir, "config", "commit.gpgsign", "false")
	gitRun(t, dir, "config", "tag.gpgsign", "false")
	return dir
}

func writeFile(t *testing.T, dir, relative, content string) {
	t.Helper()
	absolute := filepath.Join(dir, filepath.FromSlash(relative))
	if err := os.MkdirAll(filepath.Dir(absolute), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(absolute, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func commitAll(t *testing.T, dir, message string) {
	t.Helper()
	gitRun(t, dir, "add", "-A")
	gitRun(t, dir, "commit", "--quiet", "-m", message)
}

func fileByPath(files []File) map[string]File {
	result := make(map[string]File, len(files))
	for _, file := range files {
		result[file.Path] = file
	}
	return result
}

func TestStatusNotARepository(t *testing.T) {
	requireGit(t)
	service := New(canonicalTempDir(t))
	snapshot, err := service.Status(context.Background())
	if err != nil {
		t.Fatalf("status outside a repository should not fail: %v", err)
	}
	if snapshot.Repository.Available {
		t.Fatalf("repository should be unavailable: %+v", snapshot.Repository)
	}
	if snapshot.Files == nil || len(snapshot.Files) != 0 {
		t.Fatalf("files should be an empty slice: %#v", snapshot.Files)
	}
	if snapshot.Repository.UpdatedAt == "" {
		t.Fatalf("updatedAt should be set")
	}

	commits, err := service.Commits(context.Background(), 5)
	if err != nil {
		t.Fatalf("commits outside a repository: %v", err)
	}
	if commits.Available || len(commits.Commits) != 0 {
		t.Fatalf("unexpected commits: %+v", commits)
	}

	diff, err := service.Diff(context.Background(), "a.txt")
	if err != nil {
		t.Fatalf("diff outside a repository: %v", err)
	}
	if diff.Available || diff.Unstaged.Text != "" || diff.Staged.Text != "" {
		t.Fatalf("unexpected diff: %+v", diff)
	}
}

func TestStatusWorkingTreeStates(t *testing.T) {
	dir := newTestRepo(t)
	writeFile(t, dir, "modified.txt", "one\n")
	writeFile(t, dir, "deleted.txt", "gone\n")
	writeFile(t, dir, "old-name.txt", "rename me\n")
	writeFile(t, dir, "clean.txt", "clean\n")
	commitAll(t, dir, "initial")

	writeFile(t, dir, "modified.txt", "one\ntwo\n")
	staged := filepath.Join(dir, "staged.txt")
	if err := os.WriteFile(staged, []byte("staged\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	gitRun(t, dir, "add", "staged.txt")
	if err := os.Remove(filepath.Join(dir, "deleted.txt")); err != nil {
		t.Fatal(err)
	}
	gitRun(t, dir, "mv", "old-name.txt", "new-name.txt")
	writeFile(t, dir, "untracked.txt", "new\n")

	service := New(dir)
	snapshot, err := service.Status(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if !snapshot.Repository.Available {
		t.Fatalf("repository should be available: %+v", snapshot.Repository)
	}
	if !snapshot.Repository.Dirty {
		t.Fatalf("repository should be dirty")
	}
	if snapshot.Repository.Head == "" || len(snapshot.Repository.Head) != 12 {
		t.Fatalf("unexpected short HEAD: %q", snapshot.Repository.Head)
	}
	if snapshot.Repository.Branch == "" {
		t.Fatalf("branch should be set")
	}
	if snapshot.Repository.Detached || snapshot.Repository.Shallow {
		t.Fatalf("unexpected flags: %+v", snapshot.Repository)
	}
	if snapshot.Total != len(snapshot.Files) || snapshot.Truncated {
		t.Fatalf("unexpected totals: %+v", snapshot)
	}

	files := fileByPath(snapshot.Files)
	assertFile := func(path string, status FileStatus, staged, unstaged bool) {
		t.Helper()
		file, ok := files[path]
		if !ok {
			t.Fatalf("missing %s in %+v", path, snapshot.Files)
		}
		if file.Status != status || file.Staged != staged || file.Unstaged != unstaged {
			t.Fatalf("%s: got %+v", path, file)
		}
	}
	assertFile("modified.txt", StatusModified, false, true)
	assertFile("staged.txt", StatusAdded, true, false)
	assertFile("deleted.txt", StatusDeleted, false, true)
	assertFile("new-name.txt", StatusRenamed, true, false)
	assertFile("untracked.txt", StatusUntracked, false, true)
	if files["new-name.txt"].OldPath != "old-name.txt" {
		t.Fatalf("rename old path: %+v", files["new-name.txt"])
	}
	if _, ok := files["clean.txt"]; ok {
		t.Fatalf("clean file should not be listed")
	}
}

func TestStatusDetachedHead(t *testing.T) {
	dir := newTestRepo(t)
	writeFile(t, dir, "file.txt", "one\n")
	commitAll(t, dir, "initial")
	gitRun(t, dir, "checkout", "--quiet", "--detach", "HEAD")

	service := New(dir)
	snapshot, err := service.Status(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if !snapshot.Repository.Detached || snapshot.Repository.Branch != "" {
		t.Fatalf("detached state: %+v", snapshot.Repository)
	}
	if snapshot.Repository.Head == "" {
		t.Fatalf("detached HEAD should still expose the commit")
	}
}

func TestStatusInSubdirectory(t *testing.T) {
	dir := newTestRepo(t)
	writeFile(t, dir, "outside.txt", "outside\n")
	writeFile(t, dir, "sub/inside.txt", "inside\n")
	commitAll(t, dir, "initial")

	writeFile(t, dir, "outside.txt", "outside changed\n")
	writeFile(t, dir, "sub/inside.txt", "inside changed\n")

	service := New(filepath.Join(dir, "sub"))
	snapshot, err := service.Status(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.Repository.Subdirectory != "sub" {
		t.Fatalf("subdirectory: %q", snapshot.Repository.Subdirectory)
	}
	if len(snapshot.Files) != 1 || snapshot.Files[0].Path != "inside.txt" {
		t.Fatalf("files should be filtered and rebased: %+v", snapshot.Files)
	}
}

func TestDiffStagedAndUnstaged(t *testing.T) {
	dir := newTestRepo(t)
	writeFile(t, dir, "file.txt", "one\n")
	commitAll(t, dir, "initial")

	writeFile(t, dir, "file.txt", "two\n")
	service := New(dir)
	diff, err := service.Diff(context.Background(), "file.txt")
	if err != nil {
		t.Fatal(err)
	}
	if !diff.Available || diff.Unstaged.Truncated || diff.Staged.Truncated {
		t.Fatalf("unexpected diff metadata: %+v", diff)
	}
	if !strings.Contains(diff.Unstaged.Text, "-one") || !strings.Contains(diff.Unstaged.Text, "+two") {
		t.Fatalf("unstaged diff: %q", diff.Unstaged.Text)
	}
	if diff.Staged.Text != "" {
		t.Fatalf("staged diff should be empty: %q", diff.Staged.Text)
	}

	gitRun(t, dir, "add", "file.txt")
	diff, err = service.Diff(context.Background(), "file.txt")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(diff.Staged.Text, "-one") == false || strings.Contains(diff.Staged.Text, "+two") == false {
		t.Fatalf("staged diff: %q", diff.Staged.Text)
	}
	if diff.Unstaged.Text != "" {
		t.Fatalf("unstaged diff should be empty after add: %q", diff.Unstaged.Text)
	}

	service.maxDiffBytes = 64
	writeFile(t, dir, "file.txt", strings.Repeat("changed line\n", 200))
	diff, err = service.Diff(context.Background(), "file.txt")
	if err != nil {
		t.Fatal(err)
	}
	if !diff.Unstaged.Truncated {
		t.Fatalf("diff should be truncated: %+v", diff.Unstaged)
	}
	if diff.Unstaged.Bytes > 64 || len(diff.Unstaged.Text) > 64 {
		t.Fatalf("diff exceeded byte budget: %+v", diff.Unstaged)
	}
}

func TestCommitHistory(t *testing.T) {
	dir := newTestRepo(t)
	writeFile(t, dir, "file.txt", "one\n")
	commitAll(t, dir, "first subject")
	writeFile(t, dir, "file.txt", "two\n")
	commitAll(t, dir, "second subject")

	service := New(dir)
	response, err := service.Commits(context.Background(), 20)
	if err != nil {
		t.Fatal(err)
	}
	if !response.Available || len(response.Commits) != 2 {
		t.Fatalf("unexpected commits: %+v", response)
	}
	if response.Commits[0].Subject != "second subject" || response.Commits[1].Subject != "first subject" {
		t.Fatalf("wrong order: %+v", response.Commits)
	}
	for _, commit := range response.Commits {
		if len(commit.Hash) != 40 || commit.ShortHash == "" || commit.Author != "CodeMap Test" {
			t.Fatalf("unexpected commit: %+v", commit)
		}
		if _, err := time.Parse(time.RFC3339, commit.Date); err != nil {
			t.Fatalf("date %q: %v", commit.Date, err)
		}
	}

	limited, err := service.Commits(context.Background(), 1)
	if err != nil {
		t.Fatal(err)
	}
	if len(limited.Commits) != 1 || limited.Limit != 1 {
		t.Fatalf("limit not applied: %+v", limited)
	}
}

func TestCommitsWithoutAnyCommit(t *testing.T) {
	dir := newTestRepo(t)
	service := New(dir)
	response, err := service.Commits(context.Background(), 5)
	if err != nil {
		t.Fatalf("empty repository should not fail: %v", err)
	}
	if !response.Available || len(response.Commits) != 0 {
		t.Fatalf("unexpected commits: %+v", response)
	}
}

func TestGitUnavailable(t *testing.T) {
	requireGit(t)
	t.Setenv("PATH", "")
	service := New(canonicalTempDir(t))
	_, err := service.Status(context.Background())
	if !errors.Is(err, ErrGitUnavailable) {
		t.Fatalf("expected ErrGitUnavailable, got %v", err)
	}
}

func TestValidatePath(t *testing.T) {
	valid := []string{"a.txt", "src/main.go", "dir/with space.txt", "fichier-é.txt", ".gitignore", "a/b/c.ts"}
	for _, path := range valid {
		if err := ValidatePath(path); err != nil {
			t.Fatalf("%q should be valid: %v", path, err)
		}
	}
	invalid := []string{
		"", "/etc/passwd", "../secret", "a/../b", "a\\b", "C:/Windows",
		"C:notes.txt", "a:b", "a\x00b", "a\nb", "a//b", "./a", "a/.", "..",
		"\\\\server\\share", strings.Repeat("a", maxPathLength+1),
	}
	for _, path := range invalid {
		if err := ValidatePath(path); !errors.Is(err, ErrInvalidPath) {
			t.Fatalf("%q should be rejected, got %v", path, err)
		}
	}
}

func TestDiffRejectsDangerousPathWithoutRunningGit(t *testing.T) {
	service := New(canonicalTempDir(t))
	for _, path := range []string{"../x", "/etc/passwd", "C:/x", "a:b", ""} {
		if _, err := service.Diff(context.Background(), path); !errors.Is(err, ErrInvalidPath) {
			t.Fatalf("%q should be rejected, got %v", path, err)
		}
	}
}

func TestParseStatusRecords(t *testing.T) {
	records := []string{
		"# branch.oid 0123456789abcdef0123456789abcdef01234567",
		"# branch.head main",
		"# branch.upstream origin/main",
		"# branch.ab +2 -3",
		"1 .M N... 100644 100644 100644 aaaa bbbb modified.txt",
		"2 R. N... 100644 100644 100644 aaaa bbbb R100 renamed.txt",
		"old-name.txt",
		"2 C. N... 100644 100644 100644 aaaa bbbb C75 copied.txt",
		"copy-source.txt",
		"u UU N... 100644 100644 100644 100644 aaaa bbbb cccc conflict.txt",
		"1 T. N... 100644 100644 100644 aaaa bbbb typechanged.txt",
		"? untracked.txt",
		"! ignored.log",
	}
	files, info, truncated := parseStatus([]byte(strings.Join(records, "\x00")), "", 100)
	if truncated {
		t.Fatalf("unexpected truncation")
	}
	if info.Head != "0123456789ab" || info.Branch != "main" || info.Upstream != "origin/main" {
		t.Fatalf("header: %+v", info)
	}
	if info.Ahead != 2 || info.Behind != 3 || info.Detached {
		t.Fatalf("ahead/behind: %+v", info)
	}
	byPath := fileByPath(files)
	if len(files) != 6 {
		t.Fatalf("files: %+v", files)
	}
	if byPath["modified.txt"].Status != StatusModified || byPath["modified.txt"].Staged {
		t.Fatalf("modified: %+v", byPath["modified.txt"])
	}
	if byPath["renamed.txt"].Status != StatusRenamed || byPath["renamed.txt"].OldPath != "old-name.txt" {
		t.Fatalf("renamed: %+v", byPath["renamed.txt"])
	}
	if byPath["copied.txt"].Status != StatusCopied || byPath["copied.txt"].OldPath != "copy-source.txt" {
		t.Fatalf("copied: %+v", byPath["copied.txt"])
	}
	conflict := byPath["conflict.txt"]
	if conflict.Status != StatusConflicted || !conflict.Staged || !conflict.Unstaged {
		t.Fatalf("conflict: %+v", conflict)
	}
	if byPath["typechanged.txt"].Status != StatusTypeChanged {
		t.Fatalf("typechange: %+v", byPath["typechanged.txt"])
	}
	if byPath["untracked.txt"].Status != StatusUntracked || !byPath["untracked.txt"].Unstaged {
		t.Fatalf("untracked: %+v", byPath["untracked.txt"])
	}
	if _, ok := byPath["ignored.log"]; ok {
		t.Fatalf("ignored path should be skipped")
	}
}

func TestParseStatusFiltersOutsideRoot(t *testing.T) {
	records := []string{
		"# branch.oid 0123456789abcdef0123456789abcdef01234567",
		"# branch.head main",
		"1 .M N... 100644 100644 100644 aaaa bbbb sub/inside.txt",
		"1 .M N... 100644 100644 100644 aaaa bbbb other/outside.txt",
		"2 R. N... 100644 100644 100644 aaaa bbbb R100 sub/new.txt",
		"sub/old.txt",
		"2 R. N... 100644 100644 100644 aaaa bbbb R100 sub/moved.txt",
		"other/moved-from.txt",
	}
	files, _, _ := parseStatus([]byte(strings.Join(records, "\x00")), "sub", 100)
	if len(files) != 3 {
		t.Fatalf("files: %+v", files)
	}
	byPath := fileByPath(files)
	if byPath["inside.txt"].Path != "inside.txt" {
		t.Fatalf("rebased path: %+v", byPath["inside.txt"])
	}
	if byPath["new.txt"].OldPath != "old.txt" {
		t.Fatalf("rebased old path: %+v", byPath["new.txt"])
	}
	if byPath["moved.txt"].OldPath != "" {
		t.Fatalf("outside old path should be omitted: %+v", byPath["moved.txt"])
	}
	if _, ok := byPath["outside.txt"]; ok {
		t.Fatalf("outside file should be filtered")
	}
}

func TestParseStatusTruncation(t *testing.T) {
	records := []string{
		"? one.txt",
		"? two.txt",
		"? three.txt",
	}
	files, _, truncated := parseStatus([]byte(strings.Join(records, "\x00")), "", 2)
	if !truncated || len(files) != 2 {
		t.Fatalf("truncation: %v %+v", truncated, files)
	}
}
