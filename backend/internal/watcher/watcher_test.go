package watcher

import (
	"context"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestWatcherEmitsCreateEvent(t *testing.T) {
	root := t.TempDir()
	events := make(chan Event, 16)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	w, err := New(ctx, root, logger, func(event Event) { events <- event })
	if err != nil {
		t.Fatalf("create watcher: %v", err)
	}
	defer w.Close()

	path := filepath.Join(root, "created.txt")
	if err := os.WriteFile(path, []byte("hello"), 0o600); err != nil {
		t.Fatalf("write file: %v", err)
	}

	select {
	case event := <-events:
		if event.Path != "created.txt" {
			t.Fatalf("unexpected path: %q", event.Path)
		}
		if event.Op == "" {
			t.Fatal("empty operation")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for filesystem event")
	}
}
