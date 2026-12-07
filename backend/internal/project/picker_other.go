//go:build !windows && !linux

package project

import (
	"context"
	"fmt"
)

func PickFolder(ctx context.Context) (string, error) {
	return "", fmt.Errorf("%w: sélecteur de dossier non disponible sur cette plateforme", ErrInvalid)
}
