package ai

import (
	"math"
	"time"
)

// computeInferenceMetrics builds the public metrics from timestamps and the
// number of generated content chunks. FirstTokenMs is time-to-first-token
// (prompt processing included); TokensPerSecond uses only the generation
// window between the first and last generated chunk. The chunk count is an
// approximation: llama-server streams one content chunk per token in practice,
// but the SSE contract does not guarantee it.
func computeInferenceMetrics(started, firstToken, lastToken, finished time.Time, chunks int) EngineMetrics {
	metrics := EngineMetrics{GeneratedTokens: chunks}
	if chunks < 0 {
		metrics.GeneratedTokens = 0
	}
	if !firstToken.IsZero() && !started.IsZero() {
		metrics.FirstTokenMs = firstToken.Sub(started).Milliseconds()
		if metrics.FirstTokenMs < 0 {
			metrics.FirstTokenMs = 0
		}
	}
	if !firstToken.IsZero() && !lastToken.IsZero() && metrics.GeneratedTokens > 0 {
		window := lastToken.Sub(firstToken).Seconds()
		if window < 0.001 {
			window = 0.001
		}
		metrics.TokensPerSecond = math.Round(float64(metrics.GeneratedTokens)/window*100) / 100
	}
	if !finished.IsZero() {
		metrics.LastRunAt = finished.UTC().Format(time.RFC3339)
	}
	return metrics
}

func (m *Manager) recordInferenceMetrics(metrics EngineMetrics) {
	m.metricsMu.Lock()
	previous := m.metrics
	previous.GeneratedTokens = metrics.GeneratedTokens
	previous.TokensPerSecond = metrics.TokensPerSecond
	previous.FirstTokenMs = metrics.FirstTokenMs
	previous.LastRunAt = metrics.LastRunAt
	m.metrics = previous
	m.metricsMu.Unlock()
}

// engineMetricsSnapshot merges the last inference metrics with a cached
// resource sample. It never holds engineMu while reading /proc, ps or
// nvidia-smi, and it is not on the inference hot path.
func (m *Manager) engineMetricsSnapshot() EngineMetrics {
	m.metricsMu.Lock()
	metrics := m.metrics
	m.metricsMu.Unlock()

	m.engineMu.Lock()
	pid := 0
	if m.engineCmd != nil && m.engineCmd.Process != nil {
		pid = m.engineCmd.Process.Pid
	}
	// Only sample VRAM when the runtime itself appeared to activate CUDA. An
	// empty best-effort value means "unknown": do not claim GPU memory.
	backend := m.engineActiveBackend
	m.engineMu.Unlock()

	if pid > 0 {
		metrics.RamBytes, metrics.VramBytes = m.resourceSample(pid, backend)
	}
	return metrics
}

const resourceSampleTTL = 5 * time.Second

func (m *Manager) resourceSample(pid int, backend string) (int64, int64) {
	m.sampleMu.Lock()
	if m.samplePid == pid && m.sampleBackend == backend && time.Since(m.sampleAt) < resourceSampleTTL {
		ram, vram := m.sampleRAM, m.sampleVRAM
		m.sampleMu.Unlock()
		return ram, vram
	}
	m.sampleMu.Unlock()

	ram := processRSSBytes(pid)
	vram := int64(0)
	if backend == BackendCUDA {
		vram = sampleVRAMBytes(pid)
	}

	m.sampleMu.Lock()
	m.samplePid = pid
	m.sampleBackend = backend
	m.sampleRAM = ram
	m.sampleVRAM = vram
	m.sampleAt = time.Now()
	m.sampleMu.Unlock()
	return ram, vram
}

func (m *Manager) resetResourceSample() {
	m.sampleMu.Lock()
	m.samplePid = 0
	m.sampleBackend = ""
	m.sampleRAM = 0
	m.sampleVRAM = 0
	m.sampleAt = time.Time{}
	m.sampleMu.Unlock()
}
