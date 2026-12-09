package ai

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/codemap-dev/codemap/backend/internal/project"
)

func TestModelsListSelectAndDelete(t *testing.T) {
	manager, st := newTestManager(t, &fakeProject{node: &project.Node{ID: "f", Type: "file", Path: "a.go"}}, "")
	defer st.Close()
	defer manager.Close()
	ctx := context.Background()

	modelsDir := filepath.Join(manager.options.DataDir, "models")
	if err := os.MkdirAll(modelsDir, 0o755); err != nil {
		t.Fatal(err)
	}
	customPath := filepath.Join(modelsDir, "Custom-Q4_0.gguf")
	if err := os.WriteFile(customPath, []byte("model"), 0o644); err != nil {
		t.Fatal(err)
	}

	models := manager.Models()
	var curated, custom *ModelStatus
	for index := range models {
		switch models[index].ID {
		case ModelID:
			curated = &models[index]
		case "custom-q4_0":
			custom = &models[index]
		}
	}
	if curated == nil || custom == nil {
		t.Fatalf("missing curated or scanned model: %+v", models)
	}
	if !curated.Curated || curated.Present {
		t.Fatalf("curated model should be present=false but listed: %+v", curated)
	}
	if custom.Curated || !custom.Present || custom.Size == 0 {
		t.Fatalf("scanned model not reported: %+v", custom)
	}
	if custom.Quantization != "Q4_0" {
		t.Fatalf("quantization not detected: %q", custom.Quantization)
	}
	if !curated.Selected {
		t.Fatalf("curated model should be selected by default: %+v", curated)
	}

	settings, err := manager.SelectModel(ctx, "Custom-Q4_0.GGUF")
	if err != nil {
		t.Fatalf("select model: %v", err)
	}
	if settings.ModelID != "custom-q4_0" {
		t.Fatalf("selection not persisted: %+v", settings)
	}
	if manager.SelectedModelID() != "custom-q4_0" {
		t.Fatalf("effective selection: %q", manager.SelectedModelID())
	}
	if manager.modelPath() != customPath {
		t.Fatalf("modelPath = %q, want %q", manager.modelPath(), customPath)
	}
	reloaded, err := LoadSettings(ctx, st)
	if err != nil || reloaded.ModelID != "custom-q4_0" {
		t.Fatalf("settings not saved: %+v %v", reloaded, err)
	}

	if err := manager.DeleteModel("custom-q4_0"); err != nil {
		t.Fatalf("delete model: %v", err)
	}
	if _, err := os.Stat(customPath); !os.IsNotExist(err) {
		t.Fatalf("model file still present: %v", err)
	}
	reloaded, err = LoadSettings(ctx, st)
	if err != nil || reloaded.ModelID != ModelID {
		t.Fatalf("selection not reset after delete: %+v %v", reloaded, err)
	}
}

func TestDeleteModelRejectsUnknownAndOutsidePaths(t *testing.T) {
	manager, st := newTestManager(t, &fakeProject{node: &project.Node{ID: "f", Type: "file", Path: "a.go"}}, "")
	defer st.Close()
	defer manager.Close()

	if err := manager.DeleteModel("does-not-exist"); !errors.Is(err, ErrUnknownModel) {
		t.Fatalf("unknown model error = %v", err)
	}
	outside := filepath.Join(t.TempDir(), "outside.gguf")
	if err := os.WriteFile(outside, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if manager.deletableModelPath(outside) {
		t.Fatalf("outside path should not be deletable: %s", outside)
	}
	if !manager.deletableModelPath(filepath.Join(manager.modelsDir(), "inside.gguf")) {
		t.Fatal("models directory path should be deletable")
	}
	manager.options.ModelPath = outside
	if !manager.deletableModelPath(outside) {
		t.Fatal("configured model path should be deletable")
	}
}

func TestModelsDeduplicateConfiguredPath(t *testing.T) {
	manager, st := newTestManager(t, &fakeProject{node: &project.Node{ID: "f", Type: "file", Path: "a.go"}}, "")
	defer st.Close()
	defer manager.Close()

	modelsDir := manager.modelsDir()
	if err := os.MkdirAll(modelsDir, 0o755); err != nil {
		t.Fatal(err)
	}
	configured := filepath.Join(t.TempDir(), "Custom-Q4_0.gguf")
	if err := os.WriteFile(configured, []byte("model"), 0o644); err != nil {
		t.Fatal(err)
	}
	other := filepath.Join(modelsDir, "Other-Q8_0.gguf")
	if err := os.WriteFile(other, []byte("other"), 0o644); err != nil {
		t.Fatal(err)
	}
	manager.options.ModelPath = configured

	models := manager.Models()
	configuredCount := 0
	var curated *ModelStatus
	otherPresent := false
	for index := range models {
		if canonicalModelPath(models[index].Path) == canonicalModelPath(configured) {
			configuredCount++
		}
		if models[index].ID == ModelID {
			curated = &models[index]
		}
		if models[index].ID == "other-q8_0" && models[index].Present {
			otherPresent = true
		}
	}
	if configuredCount != 1 {
		t.Fatalf("configured model listed %d times: %+v", configuredCount, models)
	}
	if curated == nil || !curated.Present || !curated.Selected {
		t.Fatalf("curated entry should remain present and selected: %+v", curated)
	}
	if !otherPresent {
		t.Fatalf("distinct local model missing: %+v", models)
	}
}

func TestNormalizeModelIDAndQuantization(t *testing.T) {
	cases := map[string]string{
		"  Qwen3.5-2B-Q5_K_M.gguf ": "qwen3.5-2b-q5_k_m",
		"":                          ModelID,
	}
	for input, expected := range cases {
		if got := normalizeModelID(input); got != expected {
			t.Fatalf("normalizeModelID(%q) = %q, want %q", input, got, expected)
		}
	}
	if got := detectQuantization("model.IQ4_XS.gguf"); got != "IQ4_XS" {
		t.Fatalf("quantization = %q", got)
	}
	if got := detectQuantization("README.md"); strings.TrimSpace(got) != "" {
		t.Fatalf("unexpected quantization: %q", got)
	}
}
