package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/codemap-dev/codemap/backend/internal/ai"
	"github.com/codemap-dev/codemap/backend/internal/project"
	"github.com/codemap-dev/codemap/backend/internal/realtime"
	"github.com/codemap-dev/codemap/backend/internal/store"
)

func newTestAIAPI(t *testing.T) (*httptest.Server, string) {
	t.Helper()
	db, err := store.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	hub := realtime.NewHub(logger)
	t.Cleanup(hub.Close)
	projects := project.NewManager(context.Background(), db, hub, logger, project.ManagerOptions{})
	t.Cleanup(projects.Close)

	dataDir := t.TempDir()
	manager, err := ai.New(ai.Options{
		Store: db, Projects: projects, DataDir: dataDir,
		Version: "test", Logger: logger,
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(manager.Close)
	server := New(Options{
		Store: db, Hub: hub, Projects: projects, AI: manager,
		Version: "test", Logger: logger,
	})
	ts := httptest.NewServer(server.Handler())
	t.Cleanup(ts.Close)
	return ts, dataDir
}

func TestAIModelsAPI(t *testing.T) {
	ts, dataDir := newTestAIAPI(t)
	modelsDir := filepath.Join(dataDir, "models")
	if err := os.MkdirAll(modelsDir, 0o755); err != nil {
		t.Fatal(err)
	}
	modelPath := filepath.Join(modelsDir, "Other-Q4_0.gguf")
	if err := os.WriteFile(modelPath, []byte("model"), 0o644); err != nil {
		t.Fatal(err)
	}

	response, err := http.Get(ts.URL + "/api/v1/ai/models")
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("models status: %d", response.StatusCode)
	}
	var list struct {
		Models   []ai.ModelStatus `json:"models"`
		Selected string           `json:"selected"`
	}
	if err := json.NewDecoder(response.Body).Decode(&list); err != nil {
		t.Fatal(err)
	}
	if list.Selected != ai.ModelID || len(list.Models) < 2 {
		t.Fatalf("unexpected model list: %+v", list)
	}

	selectBody := bytes.NewReader([]byte(`{"id":"other-q4_0"}`))
	selectResponse, err := http.Post(ts.URL+"/api/v1/ai/models/select", "application/json", selectBody)
	if err != nil {
		t.Fatal(err)
	}
	defer selectResponse.Body.Close()
	if selectResponse.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(selectResponse.Body)
		t.Fatalf("select status %d: %s", selectResponse.StatusCode, body)
	}
	var selection struct {
		Selected string      `json:"selected"`
		Settings ai.Settings `json:"settings"`
	}
	if err := json.NewDecoder(selectResponse.Body).Decode(&selection); err != nil {
		t.Fatal(err)
	}
	if selection.Selected != "other-q4_0" || selection.Settings.ModelID != "other-q4_0" {
		t.Fatalf("selection not applied: %+v", selection)
	}

	unknownResponse, err := http.Post(ts.URL+"/api/v1/ai/models/select", "application/json",
		bytes.NewReader([]byte(`{"id":"missing"}`)))
	if err != nil {
		t.Fatal(err)
	}
	unknownResponse.Body.Close()
	if unknownResponse.StatusCode != http.StatusNotFound {
		t.Fatalf("unknown model status: %d", unknownResponse.StatusCode)
	}

	deleteResponse, err := http.Post(ts.URL+"/api/v1/ai/models/delete", "application/json",
		bytes.NewReader([]byte(`{"id":"other-q4_0"}`)))
	if err != nil {
		t.Fatal(err)
	}
	defer deleteResponse.Body.Close()
	if deleteResponse.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(deleteResponse.Body)
		t.Fatalf("delete status %d: %s", deleteResponse.StatusCode, body)
	}
	if _, err := os.Stat(modelPath); !os.IsNotExist(err) {
		t.Fatalf("model file still present: %v", err)
	}

	// The legacy no-body delete route remains an alias for the curated model.
	legacyResponse, err := http.Post(ts.URL+"/api/v1/ai/model/delete", "application/json", nil)
	if err != nil {
		t.Fatal(err)
	}
	legacyResponse.Body.Close()
	if legacyResponse.StatusCode != http.StatusOK {
		t.Fatalf("legacy delete status: %d", legacyResponse.StatusCode)
	}
}

func TestAISettingsAndStatusAPI(t *testing.T) {
	ts, _ := newTestAIAPI(t)

	request, err := http.NewRequest(http.MethodPut, ts.URL+"/api/v1/ai/settings",
		bytes.NewReader([]byte(`{"temperature":0.3,"gpuLayers":0,"mmap":false}`)))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(response.Body)
		t.Fatalf("settings status %d: %s", response.StatusCode, body)
	}
	var settings ai.Settings
	if err := json.NewDecoder(response.Body).Decode(&settings); err != nil {
		t.Fatal(err)
	}
	if settings.Temperature != 0.3 || settings.GPULayers != 0 || settings.Mmap {
		t.Fatalf("settings not applied: %+v", settings)
	}
	if settings.Backend != ai.BackendAuto || settings.BatchSize != ai.DefaultBatchSize {
		t.Fatalf("settings defaults lost: %+v", settings)
	}

	statusResponse, err := http.Get(ts.URL + "/api/v1/ai/status")
	if err != nil {
		t.Fatal(err)
	}
	defer statusResponse.Body.Close()
	if statusResponse.StatusCode != http.StatusOK {
		t.Fatalf("status code: %d", statusResponse.StatusCode)
	}
	var status ai.Status
	if err := json.NewDecoder(statusResponse.Body).Decode(&status); err != nil {
		t.Fatal(err)
	}
	if len(status.Models) == 0 || status.Hardware.RecommendedBackend == "" {
		t.Fatalf("status missing new fields: %+v", status)
	}
}
