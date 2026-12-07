//go:build darwin

package project

import (
	"context"
	"errors"
	"fmt"
	"os/exec"
	"strings"
)

const macPickerScript = `POSIX path of (choose folder with prompt "Sélectionner un dossier à cartographier avec CodeMap")`

func PickFolder(ctx context.Context) (string, error) {
	output, err := exec.CommandContext(ctx, "osascript", "-e", macPickerScript).Output()
	if err != nil {
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) {
			detail := strings.ToLower(string(exitErr.Stderr))
			if strings.Contains(detail, "-128") || strings.Contains(detail, "cancel") {
				return "", fmt.Errorf("%w: sélection de dossier annulée", ErrInvalid)
			}
			return "", fmt.Errorf("%w: impossible d'ouvrir le sélecteur de dossier macOS: %s", ErrInvalid, firstLine(exitErr.Stderr))
		}
		return "", fmt.Errorf("%w: impossible d'ouvrir le sélecteur de dossier macOS: %v", ErrInvalid, err)
	}
	path := normalizeMacPickerPath(string(output))
	if path == "" {
		return "", fmt.Errorf("%w: aucun dossier sélectionné", ErrInvalid)
	}
	return path, nil
}

func normalizeMacPickerPath(raw string) string {
	path := strings.TrimSpace(raw)
	if path == "" || path == "/" {
		return path
	}
	return strings.TrimRight(path, "/")
}

func firstLine(value []byte) string {
	line := strings.TrimSpace(string(value))
	if index := strings.IndexByte(line, '\n'); index >= 0 {
		line = line[:index]
	}
	if line == "" {
		return "erreur inconnue"
	}
	return line
}
