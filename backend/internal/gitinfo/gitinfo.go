// Package gitinfo exposes a read-only view of a Git worktree using the local
// git executable. It never runs a shell, never writes to the repository and
// bounds every command with a context timeout and an output budget.
package gitinfo

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const (
	defaultTimeout    = 10 * time.Second
	diffTimeout       = 10 * time.Second
	defaultMaxDiff    = 512 * 1024
	maxCommandOutput  = 16 * 1024 * 1024
	defaultMaxStatus  = 20000
	defaultCommitList = 20
	maxCommitList     = 50
	maxPathLength     = 4096
)

// ErrGitUnavailable means the git executable could not be started at all.
// Callers should answer 501 rather than pretending the directory is not a
// repository.
var ErrGitUnavailable = errors.New("git executable unavailable")

// ErrInvalidPath means a caller-supplied path is not a safe repository-relative
// path.
var ErrInvalidPath = errors.New("invalid git path")

// Service reads Git metadata for a single CodeMap project root.
type Service struct {
	root           string
	timeout        time.Duration
	maxDiffBytes   int
	maxStatusFiles int
}

// New returns a Service for root. The root is expected to be an already
// canonical absolute directory (as produced by project.CanonicalRoot).
func New(root string) *Service {
	return &Service{
		root:           filepath.Clean(root),
		timeout:        defaultTimeout,
		maxDiffBytes:   defaultMaxDiff,
		maxStatusFiles: defaultMaxStatus,
	}
}

// repositoryContext is the resolved location of the Git worktree containing
// the CodeMap root.
type repositoryContext struct {
	topLevel string
	// prefix is the slash-separated path from the worktree root to the CodeMap
	// root, empty when both are the same directory.
	prefix  string
	shallow bool
}

// resolve asks git for the worktree top level. A directory that is not inside
// a worktree yields (nil, nil): the feature reports available=false rather than
// failing the request.
func (s *Service) resolve(ctx context.Context) (*repositoryContext, error) {
	output, err := s.run(ctx, s.root, detectTimeout(), "rev-parse", "--show-toplevel")
	if err != nil {
		if errors.Is(err, ErrGitUnavailable) ||
			errors.Is(err, context.Canceled) ||
			errors.Is(err, context.DeadlineExceeded) {
			return nil, err
		}
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			return nil, nil
		}
		return nil, err
	}
	topLevel := strings.TrimSpace(string(output))
	if topLevel == "" {
		return nil, nil
	}
	if absolute, absErr := filepath.Abs(topLevel); absErr == nil {
		topLevel = absolute
	}
	topLevel = filepath.Clean(topLevel)

	relative, relErr := filepath.Rel(topLevel, s.root)
	if relErr != nil {
		return nil, nil
	}
	prefix := ""
	if relative != "." {
		if relative == ".." || strings.HasPrefix(relative, ".."+string(filepath.Separator)) || filepath.IsAbs(relative) {
			// The CodeMap root is not inside this worktree; treat it as absent.
			return nil, nil
		}
		prefix = filepath.ToSlash(relative)
	}

	shallow := false
	if value, shallowErr := s.run(ctx, topLevel, detectTimeout(), "rev-parse", "--is-shallow-repository"); shallowErr == nil {
		shallow = strings.TrimSpace(string(value)) == "true"
	}
	return &repositoryContext{topLevel: topLevel, prefix: prefix, shallow: shallow}, nil
}

func detectTimeout() time.Duration { return 5 * time.Second }

// run executes git and returns its standard output, bounded by
// maxCommandOutput.
func (s *Service) run(ctx context.Context, dir string, timeout time.Duration, args ...string) ([]byte, error) {
	output := &limitedBuffer{limit: maxCommandOutput}
	if err := s.runTo(ctx, dir, timeout, output, args...); err != nil {
		return nil, err
	}
	return output.Bytes(), nil
}

// runTo executes git with stdout streamed to output. Arguments are always a
// fixed array; no shell is involved. Only read-only subcommands are used by
// callers.
func (s *Service) runTo(ctx context.Context, dir string, timeout time.Duration, output io.Writer, args ...string) error {
	if timeout <= 0 {
		timeout = defaultTimeout
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	full := make([]string, 0, len(args)+8)
	full = append(full,
		"--no-pager",
		"-C", dir,
		"-c", "core.quotepath=false",
		"-c", "core.fsmonitor=false",
	)
	full = append(full, args...)

	command := exec.CommandContext(ctx, "git", full...)
	command.Env = gitEnv()
	command.Stdout = output
	stderr := &limitedBuffer{limit: 8 << 10}
	command.Stderr = stderr
	// Do not let a grandchild that inherited the pipes keep Wait blocked after
	// the context deadline.
	command.WaitDelay = 2 * time.Second
	if err := command.Run(); err != nil {
		return classifyExecError(ctx, err, stderr.String())
	}
	return nil
}

func classifyExecError(ctx context.Context, err error, stderr string) error {
	if ctxErr := ctx.Err(); ctxErr != nil {
		return ctxErr
	}
	var execErr *exec.Error
	if errors.As(err, &execErr) {
		return fmt.Errorf("%w: %v", ErrGitUnavailable, execErr)
	}
	if errors.Is(err, exec.ErrNotFound) || errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("%w: %v", ErrGitUnavailable, err)
	}
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		message := strings.TrimSpace(stderr)
		if message != "" {
			return fmt.Errorf("%w: %s", err, message)
		}
		return err
	}
	return err
}

// gitEnv copies the process environment, forcing read-only/non-interactive Git
// settings. Overrides replace inherited values instead of duplicating them.
func gitEnv() []string {
	base := os.Environ()
	env := make([]string, 0, len(base)+6)
	for _, entry := range base {
		name, _, _ := strings.Cut(entry, "=")
		switch strings.ToUpper(name) {
		case "GIT_OPTIONAL_LOCKS", "GIT_TERMINAL_PROMPT", "GIT_PAGER",
			"GIT_EXTERNAL_DIFF", "GIT_EDITOR", "LC_ALL", "LANG", "LANGUAGE":
			continue
		}
		env = append(env, entry)
	}
	return append(env,
		"GIT_OPTIONAL_LOCKS=0",
		"GIT_TERMINAL_PROMPT=0",
		"GIT_PAGER=cat",
		"GIT_EXTERNAL_DIFF=",
		"LC_ALL=C",
		"LANG=C",
	)
}

// limitedBuffer stores at most limit bytes and keeps consuming input so a
// subprocess never blocks on a full pipe.
type limitedBuffer struct {
	buffer    bytes.Buffer
	limit     int
	truncated bool
}

func (b *limitedBuffer) Write(data []byte) (int, error) {
	written := len(data)
	remaining := b.limit - b.buffer.Len()
	if remaining <= 0 {
		if written > 0 {
			b.truncated = true
		}
		return written, nil
	}
	if written > remaining {
		b.buffer.Write(data[:remaining])
		b.truncated = true
		return written, nil
	}
	b.buffer.Write(data)
	return written, nil
}

func (b *limitedBuffer) Bytes() []byte   { return b.buffer.Bytes() }
func (b *limitedBuffer) String() string  { return b.buffer.String() }
func (b *limitedBuffer) Len() int        { return b.buffer.Len() }
func (b *limitedBuffer) Truncated() bool { return b.truncated }

func parsePositiveInt(value string) int {
	number, err := strconv.Atoi(strings.TrimLeft(value, "+-"))
	if err != nil || number < 0 {
		return 0
	}
	return number
}
