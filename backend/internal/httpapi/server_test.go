package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/codemap-dev/codemap/backend/internal/project"
	"github.com/codemap-dev/codemap/backend/internal/realtime"
	"github.com/codemap-dev/codemap/backend/internal/store"
	"github.com/gorilla/websocket"
)

func newTestAPI(t *testing.T) (*httptest.Server, *realtime.Hub, *store.Store) {
	t.Helper()
	db, err := store.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	hub := realtime.NewHub(logger)
	t.Cleanup(hub.Close)

	projects := project.NewManager(context.Background(), db, hub, logger, project.ManagerOptions{})
	t.Cleanup(projects.Close)
	server := New(Options{Store: db, Hub: hub, Projects: projects, Version: "test-version", Commit: "test-commit", BuildDate: "2026-01-02T03:04:05Z", Logger: logger})
	ts := httptest.NewServer(server.Handler())
	t.Cleanup(ts.Close)
	return ts, hub, db
}

func TestHealth(t *testing.T) {
	ts, _, _ := newTestAPI(t)
	response, err := http.Get(ts.URL + "/api/health")
	if err != nil {
		t.Fatalf("health request: %v", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("status: got %d", response.StatusCode)
	}

	var body map[string]any
	if err := json.NewDecoder(response.Body).Decode(&body); err != nil {
		t.Fatalf("decode health: %v", err)
	}
	if body["status"] != "ok" || body["version"] != "test-version" ||
		body["commit"] != "test-commit" || body["buildDate"] != "2026-01-02T03:04:05Z" {
		t.Fatalf("unexpected health body: %v", body)
	}
}

func TestPreferencesRoundTrip(t *testing.T) {
	ts, _, _ := newTestAPI(t)
	payload := []byte(`{"ui.panelOpen":true,"ui.zoom":0.5}`)
	request, err := http.NewRequest(http.MethodPut, ts.URL+"/api/preferences", bytes.NewReader(payload))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatalf("put preferences: %v", err)
	}
	response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("put status: got %d", response.StatusCode)
	}

	response, err = http.Get(ts.URL + "/api/preferences")
	if err != nil {
		t.Fatalf("get preferences: %v", err)
	}
	defer response.Body.Close()
	var values map[string]any
	if err := json.NewDecoder(response.Body).Decode(&values); err != nil {
		t.Fatalf("decode preferences: %v", err)
	}
	if values["ui.panelOpen"] != true || values["ui.zoom"] != 0.5 {
		t.Fatalf("unexpected preferences: %v", values)
	}
}

func TestPreferencesRejectInvalidJSON(t *testing.T) {
	ts, _, _ := newTestAPI(t)
	request, _ := http.NewRequest(http.MethodPut, ts.URL+"/api/preferences", strings.NewReader("{"))
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusBadRequest {
		t.Fatalf("status: got %d", response.StatusCode)
	}
}

func TestCORSLocalhostOnly(t *testing.T) {
	ts, _, _ := newTestAPI(t)
	request, _ := http.NewRequest(http.MethodOptions, ts.URL+"/api/preferences", nil)
	request.Header.Set("Origin", "http://localhost:5173")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if got := response.Header.Get("Access-Control-Allow-Origin"); got != "http://localhost:5173" {
		t.Fatalf("allowed origin header: %q", got)
	}

	request, _ = http.NewRequest(http.MethodOptions, ts.URL+"/api/preferences", nil)
	request.Header.Set("Origin", "https://example.com")
	response, err = http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if got := response.Header.Get("Access-Control-Allow-Origin"); got != "" {
		t.Fatalf("unexpected allowed origin: %q", got)
	}
}

func TestWebSocketHelloAndBroadcast(t *testing.T) {
	ts, hub, _ := newTestAPI(t)
	url := "ws" + strings.TrimPrefix(ts.URL, "http") + "/ws"
	conn, _, err := websocket.DefaultDialer.Dial(url, nil)
	if err != nil {
		t.Fatalf("dial websocket: %v", err)
	}
	defer conn.Close()

	_ = conn.SetReadDeadline(time.Now().Add(3 * time.Second))
	var hello realtime.Event
	if err := conn.ReadJSON(&hello); err != nil {
		t.Fatalf("read hello: %v", err)
	}
	if hello.Type != "hello" {
		t.Fatalf("expected hello, got %q", hello.Type)
	}

	hub.Broadcast(realtime.Event{Type: "fs.event", Payload: map[string]string{"path": "README.md", "op": "write"}})
	var event realtime.Event
	if err := conn.ReadJSON(&event); err != nil {
		t.Fatalf("read broadcast: %v", err)
	}
	if event.Type != "fs.event" {
		t.Fatalf("expected fs.event, got %q", event.Type)
	}
}
