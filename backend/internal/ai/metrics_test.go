package ai

import (
	"testing"
	"time"
)

func TestComputeInferenceMetrics(t *testing.T) {
	started := time.Unix(100, 0)
	first := started.Add(250 * time.Millisecond)
	last := started.Add(1750 * time.Millisecond)
	finished := started.Add(2 * time.Second)
	metrics := computeInferenceMetrics(started, first, last, finished, 20)
	if metrics.GeneratedTokens != 20 {
		t.Fatalf("generated tokens = %d", metrics.GeneratedTokens)
	}
	if metrics.FirstTokenMs != 250 {
		t.Fatalf("first token latency = %d", metrics.FirstTokenMs)
	}
	// 20 chunks over a 1.5 s generation window, not over the 2 s total.
	if metrics.TokensPerSecond != 13.33 {
		t.Fatalf("tokens per second = %v", metrics.TokensPerSecond)
	}
	if metrics.LastRunAt != finished.UTC().Format(time.RFC3339) {
		t.Fatalf("last run at = %q", metrics.LastRunAt)
	}

	// Prompt processing dominates the total duration but must not lower the
	// generation speed.
	slowPromptStart := time.Unix(200, 0)
	slowFirst := slowPromptStart.Add(14 * time.Second)
	slowLast := slowFirst.Add(2 * time.Second)
	slowMerge := computeInferenceMetrics(slowPromptStart, slowFirst, slowLast, slowFirst.Add(2*time.Second), 40)
	if slowMerge.FirstTokenMs != 14000 {
		t.Fatalf("slow prompt TTFT = %d", slowMerge.FirstTokenMs)
	}
	if slowMerge.TokensPerSecond != 20 {
		t.Fatalf("slow prompt tokens per second = %v", slowMerge.TokensPerSecond)
	}

	empty := computeInferenceMetrics(started, time.Time{}, time.Time{}, started, 0)
	if empty.FirstTokenMs != 0 || empty.TokensPerSecond != 0 || empty.GeneratedTokens != 0 {
		t.Fatalf("empty metrics = %+v", empty)
	}

	// A single non-streamed chunk has no generation window: report unknown
	// speed rather than a bogus value.
	single := computeInferenceMetrics(started, first, time.Time{}, finished, 1)
	if single.TokensPerSecond != 0 || single.GeneratedTokens != 1 {
		t.Fatalf("single chunk metrics = %+v", single)
	}
}

func TestRecordInferenceMetricsKeepsResourceValues(t *testing.T) {
	manager := &Manager{}
	manager.metrics = EngineMetrics{RamBytes: 1024, VramBytes: 2048}
	manager.recordInferenceMetrics(EngineMetrics{
		GeneratedTokens: 5, TokensPerSecond: 2.5, FirstTokenMs: 100,
		LastRunAt: "2026-01-01T00:00:00Z",
	})
	snapshot := manager.engineMetricsSnapshot()
	if snapshot.GeneratedTokens != 5 || snapshot.TokensPerSecond != 2.5 || snapshot.FirstTokenMs != 100 {
		t.Fatalf("inference metrics not recorded: %+v", snapshot)
	}
	if snapshot.RamBytes != 1024 || snapshot.VramBytes != 2048 {
		t.Fatalf("resource metrics were overwritten: %+v", snapshot)
	}
}
