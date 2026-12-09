// Command releasepack builds the portable CodeMap archives published on
// GitHub Releases. It only packages already-built artifacts; it never builds
// or runs the application and never touches the analysed project.
package main

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"
)

const (
	windowsBinary = "codemap.exe"
	unixBinary    = "codemap"
)

type options struct {
	goos       string
	goarch     string
	version    string
	commit     string
	buildDate  string
	binary     string
	root       string
	outDir     string
	runtimeDir string
}

type archiveEntry struct {
	name  string
	mode  fs.FileMode
	size  int64
	open  func() (io.ReadCloser, error)
	bytes []byte
}

func main() {
	var o options
	flag.StringVar(&o.goos, "os", "", "target operating system (windows, linux, darwin)")
	flag.StringVar(&o.goarch, "arch", "", "target architecture (amd64, arm64)")
	flag.StringVar(&o.version, "version", "", "release version without the leading v")
	flag.StringVar(&o.commit, "commit", "unknown", "source commit")
	flag.StringVar(&o.buildDate, "build-date", "unknown", "UTC build timestamp")
	flag.StringVar(&o.binary, "binary", "", "path to the built binary")
	flag.StringVar(&o.root, "root", ".", "repository root containing README/LICENSE/docs")
	flag.StringVar(&o.outDir, "outdir", "dist", "output directory")
	flag.StringVar(&o.runtimeDir, "runtime-dir", "", "optional directory containing the bundled AI runtime (copied under runtime/)")
	flag.Parse()

	if _, err := packageRelease(o); err != nil {
		fmt.Fprintln(os.Stderr, "releasepack:", err)
		os.Exit(1)
	}
}

func packageRelease(o options) (string, error) {
	if err := validate(o); err != nil {
		return "", err
	}
	if err := os.MkdirAll(o.outDir, 0o755); err != nil {
		return "", fmt.Errorf("create output directory: %w", err)
	}

	base := fmt.Sprintf("codemap-%s-%s", o.goos, o.goarch)
	extension := ".tar.gz"
	if o.goos == "windows" {
		extension = ".zip"
	}
	archive := filepath.Join(o.outDir, base+extension)

	entries, err := collectEntries(o, base)
	if err != nil {
		return "", err
	}
	if err := writeArchive(archive, o.goos, entries); err != nil {
		return "", err
	}

	sum, err := checksum(archive)
	if err != nil {
		return "", err
	}
	checksumPath := archive + ".sha256"
	line := sum + "  " + filepath.Base(archive) + "\n"
	if err := os.WriteFile(checksumPath, []byte(line), 0o644); err != nil {
		return "", fmt.Errorf("write checksum: %w", err)
	}
	fmt.Printf("archive: %s\nsha256: %s\n", archive, sum)
	return archive, nil
}

func validate(o options) error {
	switch o.goos {
	case "windows", "linux", "darwin":
	default:
		return fmt.Errorf("unsupported OS %q", o.goos)
	}
	switch o.goarch {
	case "amd64", "arm64":
	default:
		return fmt.Errorf("unsupported architecture %q", o.goarch)
	}
	if strings.TrimSpace(o.version) == "" || strings.ContainsAny(o.version, `/\`) {
		return errors.New("version must be a non-empty single path component")
	}
	if o.binary == "" {
		return errors.New("binary path is required")
	}
	info, err := os.Stat(o.binary)
	if err != nil {
		return fmt.Errorf("binary: %w", err)
	}
	if !info.Mode().IsRegular() || info.Size() == 0 {
		return fmt.Errorf("binary %q is not a regular non-empty file", o.binary)
	}
	if strings.TrimSpace(o.runtimeDir) != "" {
		runtimeInfo, err := os.Stat(o.runtimeDir)
		if err != nil {
			return fmt.Errorf("runtime directory: %w", err)
		}
		if !runtimeInfo.IsDir() {
			return fmt.Errorf("runtime path %q is not a directory", o.runtimeDir)
		}
	}
	return nil
}

func collectEntries(o options, base string) ([]archiveEntry, error) {
	binaryName := unixBinary
	if o.goos == "windows" {
		binaryName = windowsBinary
	}
	versionInfo := fmt.Sprintf(
		"CodeMap %s\nCommit: %s\nBuild date: %s\nPlatform: %s/%s\n",
		o.version, o.commit, o.buildDate, o.goos, o.goarch,
	)
	entries := []archiveEntry{
		fileEntry(path.Join(base, binaryName), o.binary, 0o755, o.goos == "windows"),
		fileEntry(path.Join(base, "README.md"), filepath.Join(o.root, "README.md"), 0o644, false),
		fileEntry(path.Join(base, "LICENSE"), filepath.Join(o.root, "LICENSE"), 0o644, false),
		fileEntry(path.Join(base, "THIRD_PARTY_NOTICES.md"), filepath.Join(o.root, "docs", "THIRD_PARTY_NOTICES.md"), 0o644, false),
		fileEntry(path.Join(base, "INSTALLATION.md"), filepath.Join(o.root, "docs", "INSTALLATION.md"), 0o644, false),
		{
			name:  path.Join(base, "VERSION"),
			mode:  0o644,
			size:  int64(len(versionInfo)),
			bytes: []byte(versionInfo),
		},
	}
	docsDir := filepath.Join(o.root, "docs")
	if info, err := os.Stat(docsDir); err == nil && info.IsDir() {
		walkErr := filepath.WalkDir(docsDir, func(current string, entry fs.DirEntry, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}
			if entry.IsDir() {
				return nil
			}
			relative, err := filepath.Rel(docsDir, current)
			if err != nil {
				return err
			}
			entries = append(entries, fileEntry(
				path.Join(base, "docs", filepath.ToSlash(relative)),
				current,
				0o644,
				false,
			))
			return nil
		})
		if walkErr != nil {
			return nil, fmt.Errorf("read docs: %w", walkErr)
		}
	}
	if strings.TrimSpace(o.runtimeDir) != "" {
		walkErr := filepath.WalkDir(o.runtimeDir, func(current string, entry fs.DirEntry, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}
			if entry.IsDir() {
				return nil
			}
			info, err := entry.Info()
			if err != nil {
				return err
			}
			if !info.Mode().IsRegular() {
				return nil
			}
			relative, err := filepath.Rel(o.runtimeDir, current)
			if err != nil {
				return err
			}
			entries = append(entries, fileEntry(
				path.Join(base, "runtime", filepath.ToSlash(relative)),
				current,
				info.Mode().Perm(),
				o.goos == "windows",
			))
			return nil
		})
		if walkErr != nil {
			return nil, fmt.Errorf("read runtime directory: %w", walkErr)
		}
	}
	for _, entry := range entries {
		if entry.bytes == nil && entry.open == nil {
			return nil, fmt.Errorf("missing file for %s", entry.name)
		}
	}
	return entries, nil
}

func fileEntry(name, source string, mode fs.FileMode, windows bool) archiveEntry {
	if windows && mode == 0o755 {
		mode = 0o644
	}
	info, err := os.Stat(source)
	if err != nil {
		return archiveEntry{name: name, mode: mode, open: func() (io.ReadCloser, error) {
			return nil, fmt.Errorf("stat %s: %w", source, err)
		}}
	}
	return archiveEntry{
		name: name,
		mode: mode,
		size: info.Size(),
		open: func() (io.ReadCloser, error) {
			return os.Open(source)
		},
	}
}

func writeArchive(target, goos string, entries []archiveEntry) error {
	temp, err := os.CreateTemp(filepath.Dir(target), filepath.Base(target)+".*")
	if err != nil {
		return fmt.Errorf("create archive: %w", err)
	}
	tempName := temp.Name()
	cleanup := func() {
		_ = temp.Close()
		_ = os.Remove(tempName)
	}
	if err := temp.Close(); err != nil {
		cleanup()
		return err
	}

	if goos == "windows" {
		err = writeZip(tempName, entries)
	} else {
		err = writeTarGz(tempName, entries)
	}
	if err != nil {
		_ = os.Remove(tempName)
		return err
	}
	if err := os.Remove(target); err != nil && !os.IsNotExist(err) {
		_ = os.Remove(tempName)
		return fmt.Errorf("replace archive: %w", err)
	}
	if err := os.Rename(tempName, target); err != nil {
		_ = os.Remove(tempName)
		return fmt.Errorf("move archive: %w", err)
	}
	return nil
}

func writeZip(target string, entries []archiveEntry) error {
	file, err := os.Create(target)
	if err != nil {
		return err
	}
	defer file.Close()
	writer := zip.NewWriter(file)
	modified := time.Date(1980, 1, 1, 0, 0, 0, 0, time.UTC)
	for _, entry := range entries {
		header := &zip.FileHeader{Name: entry.name, Method: zip.Deflate, Modified: modified}
		header.SetMode(entry.mode)
		part, err := writer.CreateHeader(header)
		if err != nil {
			_ = writer.Close()
			return err
		}
		if err := copyEntry(part, entry); err != nil {
			_ = writer.Close()
			return err
		}
	}
	return writer.Close()
}

func writeTarGz(target string, entries []archiveEntry) error {
	file, err := os.Create(target)
	if err != nil {
		return err
	}
	defer file.Close()
	gzipWriter := gzip.NewWriter(file)
	tarWriter := tar.NewWriter(gzipWriter)
	for _, entry := range entries {
		header := &tar.Header{
			Name:     entry.name,
			Mode:     int64(entry.mode.Perm()),
			Size:     entry.size,
			Typeflag: tar.TypeReg,
			ModTime:  time.Unix(0, 0).UTC(),
		}
		if err := tarWriter.WriteHeader(header); err != nil {
			_ = tarWriter.Close()
			_ = gzipWriter.Close()
			return err
		}
		if err := copyEntry(tarWriter, entry); err != nil {
			_ = tarWriter.Close()
			_ = gzipWriter.Close()
			return err
		}
	}
	if err := tarWriter.Close(); err != nil {
		_ = gzipWriter.Close()
		return err
	}
	return gzipWriter.Close()
}

func copyEntry(destination io.Writer, entry archiveEntry) error {
	if entry.bytes != nil {
		_, err := io.Copy(destination, bytes.NewReader(entry.bytes))
		return err
	}
	if entry.open == nil {
		return fmt.Errorf("no reader for %s", entry.name)
	}
	source, err := entry.open()
	if err != nil {
		return err
	}
	defer source.Close()
	_, err = io.Copy(destination, source)
	return err
}

func checksum(path string) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer file.Close()
	hash := sha256.New()
	if _, err := io.Copy(hash, file); err != nil {
		return "", err
	}
	return hex.EncodeToString(hash.Sum(nil)), nil
}
