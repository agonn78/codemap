//go:build windows

package project

import (
	"context"
	"fmt"
	"os/exec"
	"strings"
	"syscall"
)

func PickFolder(ctx context.Context) (string, error) {
	script := `
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = "Sélectionner un dossier à cartographier avec CodeMap"
$dialog.ShowNewFolderButton = $false
if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
  [Console]::Out.Write($dialog.SelectedPath)
}
`
	command := exec.CommandContext(ctx, "powershell.exe", "-NoProfile", "-STA", "-Command", script)
	command.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	output, err := command.Output()
	if err != nil {
		return "", fmt.Errorf("%w: sélection de dossier annulée ou indisponible", ErrInvalid)
	}
	path := strings.TrimSpace(string(output))
	if path == "" {
		return "", fmt.Errorf("%w: aucun dossier sélectionné", ErrInvalid)
	}
	return path, nil
}
