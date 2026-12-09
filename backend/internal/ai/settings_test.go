package ai

import (
	"encoding/json"
	"testing"
)

func TestSettingsBackwardCompatibleJSON(t *testing.T) {
	var settings Settings
	old := []byte(`{
		"temperature": 0.4,
		"topP": 0.8,
		"maxTokens": 900,
		"contextSize": 4096,
		"threads": 4,
		"idleUnloadSeconds": 120,
		"runtimePath": "/opt/llama/llama-server"
	}`)
	if err := json.Unmarshal(old, &settings); err != nil {
		t.Fatalf("decode old settings: %v", err)
	}
	if settings.ModelID != ModelID || settings.Backend != BackendAuto {
		t.Fatalf("missing model/backend defaults: %+v", settings)
	}
	if settings.GPULayers != DefaultGPULayers {
		t.Fatalf("gpu layers default: got %d", settings.GPULayers)
	}
	if settings.BatchSize != DefaultBatchSize || settings.UBatchSize != DefaultUBatchSize {
		t.Fatalf("batch defaults: %+v", settings)
	}
	if !settings.Mmap || settings.FlashAttention {
		t.Fatalf("mmap/flash defaults: %+v", settings)
	}
	if settings.Temperature != 0.4 || settings.RuntimePath != "/opt/llama/llama-server" {
		t.Fatalf("old fields were not preserved: %+v", settings)
	}

	var explicit Settings
	if err := json.Unmarshal([]byte(`{"mmap":false,"gpuLayers":0}`), &explicit); err != nil {
		t.Fatal(err)
	}
	if explicit.Mmap || explicit.GPULayers != 0 {
		t.Fatalf("explicit false/zero were not preserved: %+v", explicit)
	}
}

func TestSanitizeNewSettingsFields(t *testing.T) {
	cleaned := sanitizeSettings(Settings{
		Temperature: 0.2, TopP: 0.9, MaxTokens: 1400, ContextSize: 8192,
		ModelID: "  My-Model.GGUF ", Backend: " CUDA ",
		GPULayers: 5000, BatchSize: 1, UBatchSize: 99999,
		Mmap: true, FlashAttention: true,
	})
	if cleaned.ModelID != "my-model" {
		t.Fatalf("model id not normalized: %q", cleaned.ModelID)
	}
	if cleaned.Backend != BackendCUDA {
		t.Fatalf("backend not normalized: %q", cleaned.Backend)
	}
	if cleaned.GPULayers != 999 {
		t.Fatalf("gpu layers not clamped: %d", cleaned.GPULayers)
	}
	if cleaned.BatchSize != 64 || cleaned.UBatchSize != 2048 {
		t.Fatalf("batch sizes not clamped: %+v", cleaned)
	}

	invalid := sanitizeSettings(Settings{
		Temperature: 0.2, TopP: 0.9, MaxTokens: 1400, ContextSize: 8192,
		ModelID: "x", Backend: "quantum", GPULayers: -50,
		BatchSize: 512, UBatchSize: 256, Mmap: true,
	})
	if invalid.Backend != BackendAuto || invalid.GPULayers != -1 {
		t.Fatalf("invalid values not sanitized: %+v", invalid)
	}

	empty := sanitizeSettings(Settings{})
	if empty.ModelID != ModelID || empty.Backend != BackendAuto {
		t.Fatalf("empty settings defaults: %+v", empty)
	}
	if empty.BatchSize != DefaultBatchSize || empty.UBatchSize != DefaultUBatchSize {
		t.Fatalf("zero batch sizes did not fall back to defaults: %+v", empty)
	}
}
