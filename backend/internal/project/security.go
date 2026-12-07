package project

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"strings"
)

func CanonicalRoot(root string) (string, error) {
	if strings.TrimSpace(root) == "" {
		return "", fmt.Errorf("%w: dossier racine vide", ErrInvalid)
	}
	absolute, err := filepath.Abs(root)
	if err != nil {
		return "", fmt.Errorf("%w: chemin racine invalide", ErrInvalid)
	}
	resolved, err := filepath.EvalSymlinks(absolute)
	if err != nil {
		return "", fmt.Errorf("%w: dossier racine introuvable", ErrNotFound)
	}
	info, err := os.Stat(resolved)
	if err != nil {
		return "", fmt.Errorf("%w: dossier racine inaccessible", ErrNotFound)
	}
	if !info.IsDir() {
		return "", fmt.Errorf("%w: la racine doit être un dossier", ErrInvalid)
	}
	return filepath.Clean(resolved), nil
}

func ProjectIDForRoot(canonicalRoot string) string {
	value := filepath.Clean(canonicalRoot)
	if runtime.GOOS == "windows" {
		value = strings.ToLower(value)
	}
	return "p_" + shortHash(value, 16)
}

func NodeID(projectID, nodeType, relativePath string) string {
	prefix := "f_"
	if nodeType == "folder" {
		prefix = "d_"
	}
	return prefix + shortHash(projectID+"\x00"+relativePath+"\x00"+nodeType, 16)
}

func shortHash(value string, hexBytes int) string {
	sum := sha256.Sum256([]byte(value))
	size := hexBytes
	if size <= 0 || size > len(sum) {
		size = len(sum)
	}
	return hex.EncodeToString(sum[:size])
}

func ValidateRelative(relative string) error {
	if relative == "" {
		return fmt.Errorf("%w: chemin vide", ErrInvalid)
	}
	if strings.ContainsRune(relative, 0) || strings.ContainsAny(relative, "\r\n") {
		return fmt.Errorf("%w: caractère interdit dans le chemin", ErrInvalid)
	}
	if strings.Contains(relative, "\\") {
		return fmt.Errorf("%w: séparateur non normalisé", ErrInvalid)
	}
	if path.IsAbs(relative) || filepath.IsAbs(relative) || filepath.VolumeName(relative) != "" {
		return fmt.Errorf("%w: chemin absolu interdit", ErrInvalid)
	}
	// Reject Windows drive-absolute paths ("C:/dir") on every platform: on
	// Unix they are not absolute, but accepting them would make the same API
	// payload behave differently per OS. Drive-relative names ("C:notes.txt")
	// remain valid POSIX filenames; the Windows-only colon check below rejects
	// them, along with alternate data streams.
	if len(relative) >= 3 && isASCIILetter(relative[0]) && relative[1] == ':' &&
		(relative[2] == '/' || relative[2] == '\\') {
		return fmt.Errorf("%w: chemin absolu interdit", ErrInvalid)
	}
	if runtime.GOOS == "windows" && strings.Contains(relative, ":") {
		return fmt.Errorf("%w: flux alternatif interdit", ErrInvalid)
	}
	clean := path.Clean(relative)
	if clean != relative {
		return fmt.Errorf("%w: chemin non normalisé", ErrInvalid)
	}
	for _, segment := range strings.Split(relative, "/") {
		if segment == "" || segment == "." || segment == ".." {
			return fmt.Errorf("%w: traversée de répertoire interdite", ErrInvalid)
		}
	}
	return nil
}

// SecureResolve turns a project-relative path into an absolute path, refusing
// absolute paths, traversal, symlink components and anything outside root.
func SecureResolve(root, relative string) (string, error) {
	if err := ValidateRelative(relative); err != nil {
		return "", err
	}
	root = filepath.Clean(root)
	absolute := filepath.Clean(filepath.Join(root, filepath.FromSlash(relative)))
	if !pathInside(root, absolute) {
		return "", fmt.Errorf("%w: chemin hors racine", ErrForbidden)
	}

	current := root
	for _, segment := range strings.Split(relative, "/") {
		current = filepath.Join(current, segment)
		info, err := os.Lstat(current)
		if err != nil {
			if os.IsNotExist(err) {
				return "", fmt.Errorf("%w: fichier introuvable", ErrNotFound)
			}
			return "", fmt.Errorf("%w: accès refusé", ErrForbidden)
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return "", fmt.Errorf("%w: lien symbolique interdit", ErrForbidden)
		}
	}

	// Every segment below the trusted root is checked with Lstat above, so
	// symlink components are rejected. The root itself is the trust anchor and
	// may legitimately resolve elsewhere (/var on macOS, 8.3 short names or
	// junctions on Windows); comparing EvalSymlinks(absolute) with the
	// unresolved path rejected valid files on those platforms. Handle-based
	// reads (openRooted + os.SameFile) confine the actual open, including
	// Windows reparse points.
	return absolute, nil
}

func isASCIILetter(value byte) bool {
	return (value >= 'a' && value <= 'z') || (value >= 'A' && value <= 'Z')
}

func pathInside(root, candidate string) bool {
	relative, err := filepath.Rel(root, candidate)
	if err != nil {
		return false
	}
	if relative == "." {
		return true
	}
	if relative == ".." || strings.HasPrefix(relative, ".."+string(os.PathSeparator)) || filepath.IsAbs(relative) {
		return false
	}
	return true
}

func NodeIsFile(info os.FileInfo) bool {
	return info.Mode().IsRegular()
}

// openRooted opens a file through an os.Root handle, which resolves paths
// inside the canonical root with handle-based traversal protection. It closes
// the remaining TOCTOU window of resolving a path string then opening it.
func openRooted(root, relative string) (*os.File, error) {
	if err := ValidateRelative(relative); err != nil {
		return nil, err
	}
	rootFS, err := os.OpenRoot(root)
	if err != nil {
		return nil, ErrForbidden
	}
	defer rootFS.Close()
	file, err := rootFS.Open(relative)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, ErrNotFound
		}
		return nil, ErrForbidden
	}
	return file, nil
}
