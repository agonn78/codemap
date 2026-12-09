package ai

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestCheckHealthSendsAPIKey(t *testing.T) {
	var authorization string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authorization = r.Header.Get("Authorization")
		if authorization != "Bearer test-key" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	if err := checkHealthWithKey(context.Background(), server.URL, "test-key"); err != nil {
		t.Fatalf("health with API key: %v", err)
	}
	if authorization != "Bearer test-key" {
		t.Fatalf("authorization header = %q", authorization)
	}

	// External endpoints keep the unauthenticated health probe.
	authorization = ""
	if err := checkHealth(context.Background(), server.URL); err == nil {
		t.Fatal("expected unauthenticated probe to be rejected by the test server")
	}
	if authorization != "" {
		t.Fatalf("external probe should not send authorization: %q", authorization)
	}
}

func TestBackendFromLogAndDevices(t *testing.T) {
	if got := backendFromLog("any log", BackendCPU); got != BackendCPU {
		t.Fatalf("cpu requested = %q", got)
	}
	if got := backendFromLog("load_tensors: using device CUDA0", BackendCUDA); got != BackendCUDA {
		t.Fatalf("cuda log = %q", got)
	}
	if got := backendFromLog("llama_model_load: using device CPU", BackendCUDA); got != BackendCPU {
		t.Fatalf("cpu fallback log = %q", got)
	}
	if got := backendFromLog("no backend information", BackendCUDA); got != "" {
		t.Fatalf("unknown log = %q", got)
	}

	devices := "Available devices:\n  CUDA0: NVIDIA GeForce RTX 4070 (12282 MiB)\n  CPU: ...\n"
	if got := backendFromDevices(devices); got != BackendCUDA {
		t.Fatalf("cuda devices = %q", got)
	}
	vulkan := "Available devices:\n  Vulkan0: AMD Radeon (8192 MiB)\n  CPU: ...\n"
	if got := backendFromDevices(vulkan); got != BackendVulkan {
		t.Fatalf("vulkan devices = %q", got)
	}
	cpuOnly := "Available devices:\n  CPU: ...\n"
	if got := backendFromDevices(cpuOnly); got != BackendCPU {
		t.Fatalf("cpu devices = %q", got)
	}
}
