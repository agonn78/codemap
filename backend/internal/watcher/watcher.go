package watcher

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"

	"github.com/fsnotify/fsnotify"
)

type Event struct {
	Path string `json:"path"`
	Op   string `json:"op"`
}

type Options struct {
	Excluded func(relative string, isDir bool) bool
	OnError  func(error)
}

type Option func(*Options)

func WithExcluded(excluded func(relative string, isDir bool) bool) Option {
	return func(options *Options) { options.Excluded = excluded }
}

func WithErrorHandler(handler func(error)) Option {
	return func(options *Options) { options.OnError = handler }
}

type Watcher struct {
	logger  *slog.Logger
	root    string
	inner   *fsnotify.Watcher
	onEvent func(Event)
	onError func(error)
	exclude func(string, bool) bool
	cancel  context.CancelFunc
	done    chan struct{}
}

func New(ctx context.Context, root string, logger *slog.Logger, onEvent func(Event), options ...Option) (*Watcher, error) {
	if logger == nil {
		logger = slog.Default()
	}
	absolute, err := filepath.Abs(root)
	if err != nil {
		return nil, fmt.Errorf("resolve watch path: %w", err)
	}
	resolved, err := filepath.EvalSymlinks(absolute)
	if err != nil {
		return nil, fmt.Errorf("resolve watch path: %w", err)
	}
	absolute = filepath.Clean(resolved)
	info, err := os.Stat(absolute)
	if err != nil {
		return nil, fmt.Errorf("stat watch path: %w", err)
	}
	if !info.IsDir() {
		return nil, fmt.Errorf("watch path is not a directory: %s", absolute)
	}

	settings := Options{}
	for _, option := range options {
		option(&settings)
	}

	inner, err := fsnotify.NewWatcher()
	if err != nil {
		return nil, fmt.Errorf("create watcher: %w", err)
	}
	if err := addRecursive(inner, absolute, absolute, settings.Excluded); err != nil {
		_ = inner.Close()
		return nil, err
	}

	childCtx, cancel := context.WithCancel(ctx)
	w := &Watcher{
		logger:  logger,
		root:    absolute,
		inner:   inner,
		onEvent: onEvent,
		onError: settings.OnError,
		exclude: settings.Excluded,
		cancel:  cancel,
		done:    make(chan struct{}),
	}
	go w.run(childCtx)
	return w, nil
}

func (w *Watcher) Close() {
	if w == nil {
		return
	}
	w.cancel()
	<-w.done
}

func (w *Watcher) run(ctx context.Context) {
	defer close(w.done)
	defer w.inner.Close()

	for {
		select {
		case <-ctx.Done():
			return
		case event, ok := <-w.inner.Events:
			if !ok {
				return
			}
			relative, err := filepath.Rel(w.root, event.Name)
			if err != nil {
				continue
			}
			relative = filepath.ToSlash(relative)
			if relative == "." {
				continue
			}
			if w.exclude != nil && w.exclude(relative, event.Op&fsnotify.Create != 0) {
				continue
			}
			if event.Op&fsnotify.Create != 0 {
				if info, statErr := os.Lstat(event.Name); statErr == nil && info.IsDir() {
					_ = addRecursive(w.inner, w.root, event.Name, w.exclude)
				}
			}
			if w.onEvent != nil {
				w.onEvent(Event{Path: relative, Op: operation(event.Op)})
			}
		case err, ok := <-w.inner.Errors:
			if !ok {
				return
			}
			w.logger.Warn("filesystem watcher error", "error", err)
			if w.onError != nil {
				w.onError(err)
			}
		}
	}
}

func addRecursive(watcher *fsnotify.Watcher, root, start string, excluded func(string, bool) bool) error {
	return filepath.WalkDir(start, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !entry.IsDir() {
			return nil
		}
		relative, relErr := filepath.Rel(root, path)
		if relErr == nil && relative != "." && excluded != nil && excluded(filepath.ToSlash(relative), true) {
			return filepath.SkipDir
		}
		if entry.Type()&os.ModeSymlink != 0 {
			return filepath.SkipDir
		}
		if addErr := watcher.Add(path); addErr != nil {
			return fmt.Errorf("watch %s: %w", path, addErr)
		}
		return nil
	})
}

func operation(op fsnotify.Op) string {
	var operations []string
	if op&fsnotify.Create != 0 {
		operations = append(operations, "create")
	}
	if op&fsnotify.Write != 0 {
		operations = append(operations, "write")
	}
	if op&fsnotify.Remove != 0 {
		operations = append(operations, "remove")
	}
	if op&fsnotify.Rename != 0 {
		operations = append(operations, "rename")
	}
	if op&fsnotify.Chmod != 0 {
		operations = append(operations, "chmod")
	}
	if len(operations) == 0 {
		return "unknown"
	}
	return strings.Join(operations, "+")
}
