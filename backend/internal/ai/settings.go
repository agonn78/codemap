package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"strings"

	"github.com/codemap-dev/codemap/backend/internal/store"
)

const settingsKey = "ai.settings"

// LoadSettings reads the persisted inference settings and clamps every value
// to a safe range. Missing or malformed values fall back to defaults.
func LoadSettings(ctx context.Context, st *store.Store) (Settings, error) {
	settings := DefaultSettings()
	if st == nil {
		return settings, nil
	}
	values, err := st.All(ctx)
	if err != nil {
		return settings, err
	}
	raw, ok := values[settingsKey]
	if !ok || len(raw) == 0 {
		return settings, nil
	}
	var stored Settings
	if err := json.Unmarshal(raw, &stored); err != nil {
		return settings, nil
	}
	return sanitizeSettings(stored), nil
}

func SaveSettings(ctx context.Context, st *store.Store, settings Settings) (Settings, error) {
	cleaned := sanitizeSettings(settings)
	if st == nil {
		return cleaned, nil
	}
	data, err := json.Marshal(cleaned)
	if err != nil {
		return cleaned, err
	}
	if err := st.PutMany(ctx, map[string]json.RawMessage{settingsKey: data}); err != nil {
		return cleaned, fmt.Errorf("save AI settings: %w", err)
	}
	return cleaned, nil
}

func sanitizeSettings(value Settings) Settings {
	result := DefaultSettings()
	if !math.IsNaN(value.Temperature) && !math.IsInf(value.Temperature, 0) {
		result.Temperature = clampFloat(value.Temperature, 0, 2)
	}
	if !math.IsNaN(value.TopP) && !math.IsInf(value.TopP, 0) {
		result.TopP = clampFloat(value.TopP, 0.05, 1)
	}
	if value.MaxTokens > 0 {
		result.MaxTokens = clampInt(value.MaxTokens, 128, 2048)
	}
	if value.ContextSize > 0 {
		result.ContextSize = clampInt(value.ContextSize, 2048, 32768)
	}
	if value.Threads >= 0 {
		result.Threads = clampInt(value.Threads, 0, 64)
	}
	if value.IdleUnloadSeconds >= 0 {
		result.IdleUnloadSeconds = clampInt(value.IdleUnloadSeconds, 0, 3600)
	}
	result.RuntimePath = strings.TrimSpace(value.RuntimePath)
	if len(result.RuntimePath) > 512 {
		result.RuntimePath = result.RuntimePath[:512]
	}
	result.ModelID = normalizeModelID(value.ModelID)
	result.Backend = normalizeBackend(value.Backend)
	result.GPULayers = clampInt(value.GPULayers, -1, 999)
	if value.BatchSize == 0 {
		result.BatchSize = DefaultBatchSize
	} else {
		result.BatchSize = clampInt(value.BatchSize, 64, 4096)
	}
	if value.UBatchSize == 0 {
		result.UBatchSize = DefaultUBatchSize
	} else {
		result.UBatchSize = clampInt(value.UBatchSize, 32, 2048)
	}
	result.Mmap = value.Mmap
	result.FlashAttention = value.FlashAttention
	return result
}

// UnmarshalJSON overlays persisted or submitted values on top of the defaults.
// This keeps old ai.settings rows (written before the model/backend fields
// existed) valid and preserves the true default of booleans such as mmap.
func (s *Settings) UnmarshalJSON(data []byte) error {
	type settingsAlias Settings
	base := settingsAlias(DefaultSettings())
	raw := struct {
		*settingsAlias
		Mmap      *bool `json:"mmap"`
		GPULayers *int  `json:"gpuLayers"`
	}{settingsAlias: &base}
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	result := Settings(base)
	if raw.Mmap != nil {
		result.Mmap = *raw.Mmap
	}
	if raw.GPULayers != nil {
		result.GPULayers = *raw.GPULayers
	}
	*s = result
	return nil
}

func clampFloat(value, min, max float64) float64 {
	if value < min {
		return min
	}
	if value > max {
		return max
	}
	return value
}

func clampInt(value, min, max int) int {
	if value < min {
		return min
	}
	if value > max {
		return max
	}
	return value
}
