package gitinfo

import (
	"context"
	"fmt"
	"strings"

	"github.com/codemap-dev/codemap/backend/internal/project"
)

// Diff is a bounded textual diff. Truncated is true when the output exceeded
// the byte budget.
type Diff struct {
	Text      string `json:"text"`
	Bytes     int    `json:"bytes"`
	Truncated bool   `json:"truncated"`
}

// DiffResponse contains the unstaged diff and the index (staged) diff for a
// single file.
type DiffResponse struct {
	Available bool   `json:"available"`
	Path      string `json:"path"`
	Staged    Diff   `json:"staged"`
	Unstaged  Diff   `json:"unstaged"`
}

// ValidatePath accepts only normalized, project-relative slash paths. It
// reuses project.ValidateRelative and additionally rejects colons on every
// platform because a colon enables Git pathspec magic and Windows streams.
func ValidatePath(relative string) error {
	if len(relative) > maxPathLength {
		return fmt.Errorf("%w: chemin trop long", ErrInvalidPath)
	}
	if strings.Contains(relative, ":") {
		return fmt.Errorf("%w: deux-points interdit", ErrInvalidPath)
	}
	if err := project.ValidateRelative(relative); err != nil {
		return fmt.Errorf("%w: %v", ErrInvalidPath, err)
	}
	return nil
}

// Diff returns the worktree and index diffs for relative, which must be a
// validated project-relative path.
func (s *Service) Diff(ctx context.Context, relative string) (*DiffResponse, error) {
	if err := ValidatePath(relative); err != nil {
		return nil, err
	}
	response := &DiffResponse{Path: relative}
	repository, err := s.resolve(ctx)
	if err != nil {
		return nil, err
	}
	if repository == nil {
		return response, nil
	}
	response.Available = true
	repositoryPath := relative
	if repository.prefix != "" {
		repositoryPath = repository.prefix + "/" + relative
	}
	if response.Unstaged, err = s.fileDiff(ctx, repository.topLevel, repositoryPath, false); err != nil {
		return nil, err
	}
	if response.Staged, err = s.fileDiff(ctx, repository.topLevel, repositoryPath, true); err != nil {
		return nil, err
	}
	return response, nil
}

func (s *Service) fileDiff(ctx context.Context, topLevel, repositoryPath string, cached bool) (Diff, error) {
	args := []string{"diff", "--no-ext-diff", "--no-textconv", "--no-color", "--unified=3"}
	if cached {
		args = append(args, "--cached")
	}
	args = append(args, "--", repositoryPath)

	output := &limitedBuffer{limit: s.maxDiffBytes}
	if err := s.runTo(ctx, topLevel, diffTimeout, output,
		args...); err != nil {
		return Diff{}, fmt.Errorf("git diff: %w", err)
	}
	text := strings.ToValidUTF8(output.String(), "�")
	return Diff{
		Text:      text,
		Bytes:     len(text),
		Truncated: output.Truncated(),
	}, nil
}
