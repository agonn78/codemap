package main

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func prepare(t *testing.T) (options, string) {
	t.Helper()
	root := t.TempDir()
	write := func(relative, content string) {
		t.Helper()
		full := filepath.Join(root, filepath.FromSlash(relative))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("README.md", "# CodeMap\n")
	write("LICENSE", "license\n")
	write("docs/THIRD_PARTY_NOTICES.md", "notices\n")
	write("docs/INSTALLATION.md", "installation\n")
	binary := filepath.Join(root, "built-binary")
	if err := os.WriteFile(binary, []byte("binary"), 0o755); err != nil {
		t.Fatal(err)
	}
	return options{
		goos:      "windows",
		goarch:    "amd64",
		version:   "1.2.3",
		commit:    "abc123",
		buildDate: "2026-01-02T03:04:05Z",
		binary:    binary,
		root:      root,
		outDir:    filepath.Join(root, "dist"),
	}, root
}

func TestPackageWindowsZip(t *testing.T) {
	o, root := prepare(t)
	archive, err := packageRelease(o)
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Base(archive) != "codemap-windows-amd64.zip" {
		t.Fatalf("unexpected archive name: %s", archive)
	}
	reader, err := zip.OpenReader(archive)
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()
	files := make(map[string]*zip.File)
	for _, file := range reader.File {
		files[file.Name] = file
	}
	for _, name := range []string{
		"codemap-windows-amd64/codemap.exe",
		"codemap-windows-amd64/README.md",
		"codemap-windows-amd64/LICENSE",
		"codemap-windows-amd64/THIRD_PARTY_NOTICES.md",
		"codemap-windows-amd64/INSTALLATION.md",
		"codemap-windows-amd64/docs/INSTALLATION.md",
		"codemap-windows-amd64/VERSION",
	} {
		if files[name] == nil {
			t.Fatalf("missing entry %s", name)
		}
	}
	versionFile, err := files["codemap-windows-amd64/VERSION"].Open()
	if err != nil {
		t.Fatal(err)
	}
	content, _ := io.ReadAll(versionFile)
	versionFile.Close()
	for _, expected := range []string{"CodeMap 1.2.3", "Commit: abc123", "Build date: 2026-01-02T03:04:05Z", "Platform: windows/amd64"} {
		if !strings.Contains(string(content), expected) {
			t.Fatalf("VERSION missing %q: %s", expected, content)
		}
	}
	checksumBytes, err := os.ReadFile(archive + ".sha256")
	if err != nil {
		t.Fatal(err)
	}
	parts := strings.Fields(string(checksumBytes))
	if len(parts) != 2 || len(parts[0]) != 64 || parts[1] != "codemap-windows-amd64.zip" {
		t.Fatalf("unexpected checksum file: %q", checksumBytes)
	}
	if _, err := os.Stat(filepath.Join(root, "dist", "codemap-windows-amd64.zip")); err != nil {
		t.Fatal(err)
	}
}

func TestPackageLinuxTarGz(t *testing.T) {
	o, _ := prepare(t)
	o.goos = "linux"
	archive, err := packageRelease(o)
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Base(archive) != "codemap-linux-amd64.tar.gz" {
		t.Fatalf("unexpected archive name: %s", archive)
	}
	file, err := os.Open(archive)
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	gzipReader, err := gzip.NewReader(file)
	if err != nil {
		t.Fatal(err)
	}
	defer gzipReader.Close()
	tarReader := tar.NewReader(gzipReader)
	seen := make(map[string]*tar.Header)
	var versionContent []byte
	for {
		header, err := tarReader.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		seen[header.Name] = header
		if header.Name == "codemap-linux-amd64/VERSION" {
			versionContent, err = io.ReadAll(tarReader)
			if err != nil {
				t.Fatal(err)
			}
		}
	}
	binary := seen["codemap-linux-amd64/codemap"]
	if binary == nil {
		t.Fatal("missing linux binary entry")
	}
	if binary.Mode&0o111 == 0 {
		t.Fatalf("linux binary is not executable: %o", binary.Mode)
	}
	for _, name := range []string{"codemap-linux-amd64/VERSION", "codemap-linux-amd64/INSTALLATION.md"} {
		if seen[name] == nil {
			t.Fatalf("missing entry %s", name)
		}
	}
	if !strings.Contains(string(versionContent), "CodeMap 1.2.3") ||
		!strings.Contains(string(versionContent), "Platform: linux/amd64") {
		t.Fatalf("unexpected linux VERSION: %s", versionContent)
	}
}

func TestPackageIncludesBundledAIRuntime(t *testing.T) {
	o, root := prepare(t)
	o.goos = "linux"
	runtimeDir := filepath.Join(root, "ai-runtime")
	if err := os.MkdirAll(filepath.Join(runtimeDir, "cpu"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(runtimeDir, "cpu", "llama-server"), []byte("engine"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(runtimeDir, "cpu", "libggml.so"), []byte("lib"), 0o755); err != nil {
		t.Fatal(err)
	}
	o.runtimeDir = runtimeDir
	archive, err := packageRelease(o)
	if err != nil {
		t.Fatal(err)
	}
	file, err := os.Open(archive)
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	gzipReader, err := gzip.NewReader(file)
	if err != nil {
		t.Fatal(err)
	}
	defer gzipReader.Close()
	tarReader := tar.NewReader(gzipReader)
	seen := make(map[string]*tar.Header)
	for {
		header, err := tarReader.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		seen[header.Name] = header
	}
	engine := seen["codemap-linux-amd64/runtime/cpu/llama-server"]
	if engine == nil {
		t.Fatal("missing bundled llama-server")
	}
	if engine.Mode&0o111 == 0 {
		t.Fatalf("bundled runtime is not executable: %o", engine.Mode)
	}
	if seen["codemap-linux-amd64/runtime/cpu/libggml.so"] == nil {
		t.Fatal("missing bundled shared library")
	}
}

func TestRejectsUnknownTargetAndBadVersion(t *testing.T) {
	o, _ := prepare(t)
	o.goos = "plan9"
	if _, err := packageRelease(o); err == nil {
		t.Fatal("unknown OS accepted")
	}
	o, _ = prepare(t)
	o.version = "../escape"
	if _, err := packageRelease(o); err == nil {
		t.Fatal("bad version accepted")
	}
}
