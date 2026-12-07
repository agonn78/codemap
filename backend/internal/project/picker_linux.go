//go:build linux

package project

import (
	"context"
	"fmt"
	"os/exec"
	"strings"
)

func PickFolder(ctx context.Context) (string, error) {
	if path, err := exec.LookPath("zenity"); err == nil {
		output, runErr := exec.CommandContext(ctx, path, "--file-selection", "--directory", "--title=Sélectionner un dossier pour CodeMap").Output()
		if runErr == nil {
			selected := strings.TrimSpace(string(output))
			if selected != "" {
				return selected, nil
			}
		}
	}
	if path, err := exec.LookPath("kdialog"); err == nil {
		output, runErr := exec.CommandContext(ctx, path, "--getexistingdirectory", ".", "Sélectionner un dossier pour CodeMap").Output()
		if runErr == nil {
			selected := strings.TrimSpace(string(output))
			if selected != "" {
				return selected, nil
			}
		}
	}
	return "", fmt.Errorf("%w: aucun sélecteur de dossier (zenity ou kdialog) disponible", ErrInvalid)
}
