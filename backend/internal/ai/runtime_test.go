package ai

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestRuntimeLayoutsOrder(t *testing.T) {
	layouts := runtimeLayouts("/data", "/app", BackendAuto, BackendCUDA, "linux")
	var paths []string
	for _, layout := range layouts {
		paths = append(paths, layout.Path)
	}
	expected := []string{
		filepath.Join("/data", "runtime", "cuda", "llama-server"),
		filepath.Join("/data", "runtime", "cpu", "llama-server"),
		filepath.Join("/data", "runtime", "llama-server"),
		filepath.Join("/app", "runtime", "cuda", "llama-server"),
		filepath.Join("/app", "runtime", "cpu", "llama-server"),
		filepath.Join("/app", "runtime", "llama-server"),
	}
	if strings.Join(paths, "|") != strings.Join(expected, "|") {
		t.Fatalf("unexpected layout order:\n got %v\nwant %v", paths, expected)
	}
	windows := runtimeLayouts("/data", "", BackendCPU, BackendCPU, "windows")
	if len(windows) != 2 || !strings.HasSuffix(windows[0].Path, "llama-server.exe") {
		t.Fatalf("unexpected windows layout: %+v", windows)
	}
}

func TestPickRuntimePrefersConfigured(t *testing.T) {
	selection, detail := pickRuntime(runtimePickOptions{
		GOOS: "linux", DataDir: t.TempDir(), Backend: BackendCUDA,
		Configured: []string{"/configured/llama-server"},
		Exists:     func(path string) bool { return path == "/configured/llama-server" },
		LookPath:   func(string) (string, error) { return "", errors.New("absent") },
	})
	if detail != "" || selection.Source != "configured" || selection.Backend != BackendCUDA {
		t.Fatalf("configured runtime not selected: %+v %q", selection, detail)
	}
}

func TestPickRuntimeReportsMissingConfiguredPath(t *testing.T) {
	_, detail := pickRuntime(runtimePickOptions{
		GOOS: "linux", DataDir: t.TempDir(), Backend: BackendAuto,
		Configured: []string{"/missing/llama-server"},
		Exists:     func(string) bool { return false },
		LookPath:   func(string) (string, error) { return "", errors.New("absent") },
	})
	if !strings.Contains(detail, "/missing/llama-server") {
		t.Fatalf("missing configured path not reported: %q", detail)
	}
}

func TestPickRuntimeBundledBackendAndPathFallback(t *testing.T) {
	dataDir := t.TempDir()
	cpuDir := filepath.Join(dataDir, "runtime", "cpu")
	if err := os.MkdirAll(cpuDir, 0o755); err != nil {
		t.Fatal(err)
	}
	cpuBinary := filepath.Join(cpuDir, "llama-server")
	if err := os.WriteFile(cpuBinary, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	selection, detail := pickRuntime(runtimePickOptions{
		GOOS: "linux", DataDir: dataDir, Backend: BackendAuto,
		Recommended: BackendCUDA,
		Exists:      fileExecutable,
		LookPath:    func(string) (string, error) { return "", errors.New("absent") },
	})
	if detail != "" || selection.Path != cpuBinary {
		t.Fatalf("bundled cpu fallback not selected: %+v %q", selection, detail)
	}
	if selection.Source != "bundled" || !selection.Bundled || selection.Backend != BackendCPU {
		t.Fatalf("bundled metadata incorrect: %+v", selection)
	}

	selection, detail = pickRuntime(runtimePickOptions{
		GOOS: "linux", DataDir: t.TempDir(), Backend: BackendAuto,
		Recommended: BackendCPU,
		Exists:      func(string) bool { return false },
		LookPath: func(string) (string, error) {
			return "/usr/local/bin/llama-server", nil
		},
	})
	if detail != "" || selection.Source != "path" || selection.Backend != BackendCPU {
		t.Fatalf("PATH fallback incorrect: %+v %q", selection, detail)
	}
}

func TestRuntimeBackendLabelFromPathAndFallbacks(t *testing.T) {
	exists := func(path string) bool { return path == "/opt/codemap/runtime/cpu/llama-server" }
	selection, _ := pickRuntime(runtimePickOptions{
		GOOS: "linux", DataDir: t.TempDir(), Backend: BackendAuto,
		Recommended: BackendCUDA,
		Configured:  []string{"/opt/codemap/runtime/cpu/llama-server"},
		Exists:      exists,
	})
	if selection.Backend != BackendCPU {
		t.Fatalf("configured path layout backend = %q", selection.Backend)
	}

	selection, _ = pickRuntime(runtimePickOptions{
		GOOS: "linux", DataDir: t.TempDir(), Backend: BackendAuto,
		Recommended: BackendCUDA,
		Configured:  []string{"/opt/custom/llama-server"},
		Exists:      func(path string) bool { return path == "/opt/custom/llama-server" },
	})
	if selection.Backend != BackendCUDA {
		t.Fatalf("recommended backend fallback = %q", selection.Backend)
	}

	selection, _ = pickRuntime(runtimePickOptions{
		GOOS: "linux", DataDir: t.TempDir(), Backend: BackendVulkan,
		Configured: []string{"/opt/custom/llama-server"},
		Exists:     func(path string) bool { return path == "/opt/custom/llama-server" },
	})
	if selection.Backend != BackendVulkan {
		t.Fatalf("configured setting fallback = %q", selection.Backend)
	}

	selection, _ = pickRuntime(runtimePickOptions{
		GOOS: "linux", DataDir: t.TempDir(), Backend: BackendAuto,
		LookPath: func(string) (string, error) {
			return "/usr/local/runtime/vulkan/llama-server", nil
		},
		Exists: func(string) bool { return false },
	})
	if selection.Backend != BackendVulkan {
		t.Fatalf("PATH layout backend = %q", selection.Backend)
	}
}

func TestPickRuntimeExeDirBackend(t *testing.T) {
	exeDir := t.TempDir()
	vulkanDir := filepath.Join(exeDir, "runtime", "vulkan")
	if err := os.MkdirAll(vulkanDir, 0o755); err != nil {
		t.Fatal(err)
	}
	binary := filepath.Join(vulkanDir, "llama-server")
	if err := os.WriteFile(binary, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	selection, detail := pickRuntime(runtimePickOptions{
		GOOS: "linux", DataDir: t.TempDir(), ExeDir: exeDir,
		Backend: BackendAuto, Recommended: BackendVulkan,
		Exists:   fileExecutable,
		LookPath: func(string) (string, error) { return "", errors.New("absent") },
	})
	if detail != "" || selection.Path != binary || selection.Backend != BackendVulkan {
		t.Fatalf("exeDir backend runtime not selected: %+v %q", selection, detail)
	}
}

func TestBuildRuntimeArgs(t *testing.T) {
	args := strings.Join(buildRuntimeArgs(launchOptions{
		ModelPath: "/models/a.gguf", Host: "127.0.0.1", Port: 1234,
		ContextSize: 8192, Threads: 4, Jinja: true, Offline: true,
		APIKey: "secret", Optional: true, Tuning: true, NoUI: true, SingleSlot: 1,
		CORSOrigins: "localhost", GPULayers: 12,
		BatchSize: 512, UBatchSize: 256, Mmap: false, FlashAttention: true,
	}), " ")
	for _, expected := range []string{
		"-m /models/a.gguf", "--host 127.0.0.1", "--port 1234", "-c 8192",
		"-t 4", "--offline", "--api-key secret", "--no-ui", "-np 1",
		"--cors-origins localhost", "-ngl 12", "-fa on", "--batch-size 512",
		"--ubatch-size 256", "--load-mode none", "--jinja",
	} {
		if !strings.Contains(args, expected) {
			t.Fatalf("args missing %q: %s", expected, args)
		}
	}

	coreOnly := strings.Join(buildRuntimeArgs(launchOptions{
		ModelPath: "/models/a.gguf", Host: "127.0.0.1", Port: 1234,
		ContextSize: 2048, Jinja: true, Offline: true, APIKey: "secret",
		Optional: false, GPULayers: 12, BatchSize: 512, FlashAttention: true,
	}), " ")
	for _, unwanted := range []string{"--no-ui", "-np", "--cors-origins", "-ngl", "-fa", "--batch-size", "--ubatch-size", "--load-mode"} {
		if strings.Contains(coreOnly, unwanted) {
			t.Fatalf("optional flag %q should be absent: %s", unwanted, coreOnly)
		}
	}
	for _, required := range []string{"--offline", "--api-key secret", "--jinja", "-c 2048"} {
		if !strings.Contains(coreOnly, required) {
			t.Fatalf("core flag %q missing: %s", required, coreOnly)
		}
	}

	auto := strings.Join(buildRuntimeArgs(launchOptions{
		ModelPath: "/models/a.gguf", Host: "127.0.0.1", Port: 1234,
		ContextSize: 2048, Optional: true, Tuning: true, GPULayers: -1, Mmap: true,
	}), " ")
	if !strings.Contains(auto, "-ngl auto") || !strings.Contains(auto, "-fa off") {
		t.Fatalf("auto gpu/flash defaults incorrect: %s", auto)
	}
	if strings.Contains(auto, "--load-mode") || strings.Contains(auto, "--batch-size") {
		t.Fatalf("optional flags emitted without settings: %s", auto)
	}

	zeroLayers := strings.Join(buildRuntimeArgs(launchOptions{
		ModelPath: "/models/a.gguf", Host: "127.0.0.1", Port: 1234,
		ContextSize: 2048, Optional: true, Tuning: true, GPULayers: 0, Mmap: true,
	}), " ")
	if !strings.Contains(zeroLayers, "-ngl 0") {
		t.Fatalf("cpu-only gpu layers not explicit: %s", zeroLayers)
	}

	// Compatibility retry drops --no-ui/-np/--cors-origins but can keep tuning.
	compatRetry := strings.Join(buildRuntimeArgs(launchOptions{
		ModelPath: "/models/a.gguf", Host: "127.0.0.1", Port: 1234,
		ContextSize: 2048, Optional: false, Tuning: true, NoUI: true,
		GPULayers: 8, FlashAttention: false, Mmap: false,
	}), " ")
	if strings.Contains(compatRetry, "--no-ui") || strings.Contains(compatRetry, "--load-mode") {
		t.Fatalf("compatibility flags should be dropped: %s", compatRetry)
	}
	if !strings.Contains(compatRetry, "-ngl 8") || !strings.Contains(compatRetry, "-fa off") {
		t.Fatalf("tuning flags should be preserved: %s", compatRetry)
	}
}

func TestRuntimeEnvironmentPrependsLoaderPath(t *testing.T) {
	linux := runtimeEnvironment("linux", "/opt/codemap/runtime/cuda", []string{
		"HOME=/home/user", "LD_LIBRARY_PATH=/usr/lib", "PATH=/usr/bin",
	})
	if !containsEntry(linux, "LD_LIBRARY_PATH=/opt/codemap/runtime/cuda:/usr/lib") {
		t.Fatalf("linux loader path incorrect: %v", linux)
	}
	if countPrefix(linux, "LD_LIBRARY_PATH=") != 1 {
		t.Fatalf("linux loader path duplicated or missing: %v", linux)
	}
	if !containsEntry(linux, "HOME=/home/user") {
		t.Fatalf("environment not preserved: %v", linux)
	}

	darwin := runtimeEnvironment("darwin", "/Applications/CodeMap/runtime/metal", []string{"PATH=/usr/bin"})
	if !containsEntry(darwin, "DYLD_LIBRARY_PATH=/Applications/CodeMap/runtime/metal") {
		t.Fatalf("darwin loader path incorrect: %v", darwin)
	}

	windows := runtimeEnvironment("windows", `C:\CodeMap\runtime\cuda`, []string{`Path=C:\Windows`, `HOME=C:\Users\me`})
	if !containsEntry(windows, `PATH=C:\CodeMap\runtime\cuda;C:\Windows`) {
		t.Fatalf("windows loader path incorrect: %v", windows)
	}
	if countPrefix(windows, "PATH=")+countPrefix(windows, "Path=") != 1 {
		t.Fatalf("windows PATH duplicated: %v", windows)
	}
}

func containsEntry(environ []string, expected string) bool {
	for _, entry := range environ {
		if entry == expected {
			return true
		}
	}
	return false
}

func countPrefix(environ []string, prefix string) int {
	count := 0
	for _, entry := range environ {
		if strings.HasPrefix(entry, prefix) {
			count++
		}
	}
	return count
}
