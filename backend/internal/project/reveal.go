package project

import (
	"context"
	"fmt"
	"os/exec"
	"path/filepath"
	"runtime"
)

// RevealFile opens the system file browser on a validated file without
// modifying the project. Only opaque file identifiers are accepted.
func (m *Manager) RevealFile(ctx context.Context, id string) error {
	m.mu.RLock()
	if m.active == nil {
		m.mu.RUnlock()
		return ErrNoProject
	}
	node := m.active.ByID[id]
	if node == nil || node.Type != "file" {
		m.mu.RUnlock()
		return ErrNotFound
	}
	root := m.active.Summary.Root
	relative := node.Path
	m.mu.RUnlock()

	absolute, err := SecureResolve(root, relative)
	if err != nil {
		return err
	}
	name, args := revealCommand(runtime.GOOS, absolute)
	if err := exec.CommandContext(ctx, name, args...).Run(); err != nil {
		return fmt.Errorf("%w: %v", ErrUnsupported, err)
	}
	return nil
}

func revealCommand(goos, path string) (string, []string) {
	switch goos {
	case "darwin":
		return "open", []string{"-R", path}
	case "windows":
		return "explorer.exe", []string{"/select,", path}
	default:
		return "xdg-open", []string{filepath.Dir(path)}
	}
}
