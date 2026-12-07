package store

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"testing"
	"time"
)

func TestPreferencesPersistAcrossReopen(t *testing.T) {
	path := filepath.Join(t.TempDir(), "nested", "prefs.db")
	ctx := context.Background()

	first, err := Open(path)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	if err := first.PutMany(ctx, map[string]json.RawMessage{
		"ui.panelOpen": json.RawMessage("true"),
		"ui.zoom":      json.RawMessage("0.45"),
	}); err != nil {
		t.Fatalf("put preferences: %v", err)
	}
	if err := first.PutMany(ctx, map[string]json.RawMessage{
		"ui.zoom": json.RawMessage("0.8"),
	}); err != nil {
		t.Fatalf("overwrite preference: %v", err)
	}
	if err := first.Close(); err != nil {
		t.Fatalf("close store: %v", err)
	}

	second, err := Open(path)
	if err != nil {
		t.Fatalf("reopen store: %v", err)
	}
	defer second.Close()

	values, err := second.All(ctx)
	if err != nil {
		t.Fatalf("read preferences: %v", err)
	}
	if len(values) != 2 {
		t.Fatalf("expected 2 preferences, got %d", len(values))
	}
	if string(values["ui.panelOpen"]) != "true" {
		t.Fatalf("unexpected panel preference: %s", values["ui.panelOpen"])
	}
	if string(values["ui.zoom"]) != "0.8" {
		t.Fatalf("unexpected zoom preference: %s", values["ui.zoom"])
	}
}

func TestProjectPersistence(t *testing.T) {
	path := filepath.Join(t.TempDir(), "projects.db")
	ctx := context.Background()
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.UpsertProject(ctx, Project{ID: "p_1", Root: "/tmp/demo", Name: "demo", ExclusionsJSON: `["*.log"]`, LastOpenedAt: time.Now().UTC()}); err != nil {
		t.Fatal(err)
	}
	if err := s.UpsertProject(ctx, Project{ID: "p_1", Root: "/tmp/demo", Name: "demo2", ExclusionsJSON: `["*.tmp"]`, LastOpenedAt: time.Now().UTC()}); err != nil {
		t.Fatal(err)
	}
	projects, err := s.ListProjects(ctx, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(projects) != 1 || projects[0].Name != "demo2" {
		t.Fatalf("unexpected projects: %+v", projects)
	}
	if err := s.SetProjectExclusions(ctx, "p_1", `["vendor"]`); err != nil {
		t.Fatal(err)
	}
	project, err := s.GetProject(ctx, "p_1")
	if err != nil {
		t.Fatal(err)
	}
	if project.ExclusionsJSON != `["vendor"]` {
		t.Fatalf("exclusions not updated: %s", project.ExclusionsJSON)
	}
	if _, err := s.GetProject(ctx, "missing"); !errors.Is(err, ErrProjectNotFound) {
		t.Fatalf("missing project: %v", err)
	}
	_ = s.Close()
}
