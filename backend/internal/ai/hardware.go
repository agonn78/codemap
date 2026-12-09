package ai

import (
	"context"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

// GPUInfo describes one GPU reported by a detection tool. Values are
// observations only: they do not prove that a llama.cpp build can use it.
type GPUInfo struct {
	Name      string `json:"name"`
	Vendor    string `json:"vendor,omitempty"`
	Backend   string `json:"backend,omitempty"`
	VRAMBytes int64  `json:"vramBytes,omitempty"`
}

// HardwareInfo is the cached result of the local hardware probes.
type HardwareInfo struct {
	OS                 string    `json:"os"`
	Arch               string    `json:"arch"`
	CPUModel           string    `json:"cpuModel,omitempty"`
	PhysicalCores      int       `json:"physicalCores"`
	LogicalCores       int       `json:"logicalCores"`
	RAMBytes           int64     `json:"ramBytes"`
	AVX2               bool      `json:"avx2"`
	AVX512             bool      `json:"avx512"`
	GPUs               []GPUInfo `json:"gpus"`
	NVIDIA             bool      `json:"nvidia"`
	Vulkan             bool      `json:"vulkan"`
	Metal              bool      `json:"metal"`
	RecommendedBackend string    `json:"recommendedBackend"`
	DetectedAt         string    `json:"detectedAt,omitempty"`
}

const hardwareCacheTTL = 10 * time.Minute

// recommendBackend is the pure backend recommendation rule. It never claims
// that the recommended backend is validated or usable.
func recommendBackend(goos string, nvidia, vulkan, metal bool) string {
	if goos == "darwin" {
		if metal {
			return BackendMetal
		}
		return BackendCPU
	}
	if nvidia {
		return BackendCUDA
	}
	if vulkan {
		return BackendVulkan
	}
	return BackendCPU
}

func detectHardware() HardwareInfo {
	hardware := HardwareInfo{
		OS:   runtime.GOOS,
		Arch: runtime.GOARCH,
		GPUs: []GPUInfo{},
	}
	hardware.CPUModel, hardware.PhysicalCores, hardware.LogicalCores = detectCPUInfo()
	if hardware.LogicalCores <= 0 {
		hardware.LogicalCores = runtime.NumCPU()
	}
	if hardware.PhysicalCores <= 0 {
		hardware.PhysicalCores = hardware.LogicalCores
	}
	hardware.RAMBytes = totalRAMBytes()
	hardware.AVX2, hardware.AVX512 = cpuFeatures()
	hardware.Metal = detectMetal()

	var gpus []GPUInfo
	var vulkan bool
	var wait sync.WaitGroup
	wait.Add(2)
	go func() {
		defer wait.Done()
		gpus = detectNVIDIAGPUs()
	}()
	go func() {
		defer wait.Done()
		vulkan = detectVulkan()
	}()
	wait.Wait()
	if len(gpus) > 0 {
		hardware.GPUs = gpus
	}
	hardware.NVIDIA = len(gpus) > 0
	hardware.Vulkan = vulkan
	hardware.RecommendedBackend = recommendBackend(hardware.OS, hardware.NVIDIA, hardware.Vulkan, hardware.Metal)
	hardware.DetectedAt = time.Now().UTC().Format(time.RFC3339)
	return hardware
}

// HardwareStatus returns the cached detection, refreshing it lazily once the
// cache expires. Detection is never run under an engine lock.
func (m *Manager) HardwareStatus(ctx context.Context) HardwareInfo {
	m.hardwareMu.Lock()
	if m.hardwareSet && time.Since(m.hardwareAt) < hardwareCacheTTL {
		hardware := m.hardware
		m.hardwareMu.Unlock()
		return hardware
	}
	m.hardwareMu.Unlock()
	return m.refreshHardware(ctx)
}

// RefreshHardware forces a new detection pass and replaces the cache.
func (m *Manager) RefreshHardware(ctx context.Context) HardwareInfo {
	return m.refreshHardware(ctx)
}

func (m *Manager) refreshHardware(ctx context.Context) HardwareInfo {
	if ctx != nil && ctx.Err() != nil {
		m.hardwareMu.Lock()
		hardware := m.hardware
		m.hardwareMu.Unlock()
		return hardware
	}
	hardware := detectHardware()
	m.hardwareMu.Lock()
	m.hardware = hardware
	m.hardwareAt = time.Now()
	m.hardwareSet = true
	m.hardwareMu.Unlock()
	return hardware
}

func detectNVIDIAGPUs() []GPUInfo {
	output, err := runShortCommand(3*time.Second, "nvidia-smi",
		"--query-gpu=name,memory.total", "--format=csv,noheader,nounits")
	if err != nil {
		return nil
	}
	var gpus []GPUInfo
	for _, line := range strings.Split(string(output), "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		parts := strings.Split(line, ",")
		if len(parts) < 2 {
			continue
		}
		name := strings.TrimSpace(parts[0])
		if name == "" {
			continue
		}
		mib, parseErr := strconv.ParseFloat(strings.TrimSpace(parts[1]), 64)
		if parseErr != nil || mib < 0 {
			mib = 0
		}
		gpus = append(gpus, GPUInfo{
			Name:      name,
			Vendor:    "nvidia",
			Backend:   BackendCUDA,
			VRAMBytes: int64(mib * 1024 * 1024),
		})
	}
	return gpus
}

func detectVulkan() bool {
	path, err := exec.LookPath("vulkaninfo")
	if err != nil {
		return false
	}
	output, err := runShortCommand(3*time.Second, path, "--summary")
	if err != nil {
		return false
	}
	detail := strings.ToLower(string(output))
	return strings.Contains(detail, "vulkan") &&
		(strings.Contains(detail, "gpu") || strings.Contains(detail, "devicename"))
}

// sampleVRAMBytes returns the memory used by pid according to nvidia-smi. It is
// only meaningful when a CUDA runtime was selected; callers must not report it
// for CPU/Vulkan/Metal backends.
func sampleVRAMBytes(pid int) int64 {
	if pid <= 0 {
		return 0
	}
	output, err := runShortCommand(3*time.Second, "nvidia-smi",
		"--query-compute-apps=pid,used_memory", "--format=csv,noheader,nounits")
	if err != nil {
		return 0
	}
	for _, line := range strings.Split(string(output), "\n") {
		parts := strings.Split(strings.TrimSpace(line), ",")
		if len(parts) < 2 {
			continue
		}
		processID, parseErr := strconv.Atoi(strings.TrimSpace(parts[0]))
		if parseErr != nil || processID != pid {
			continue
		}
		mib, parseErr := strconv.ParseFloat(strings.TrimSpace(parts[1]), 64)
		if parseErr != nil || mib < 0 {
			return 0
		}
		return int64(mib * 1024 * 1024)
	}
	return 0
}

// runShortCommand runs a probe with a hard timeout. It never uses a shell and
// never lets a hanging tool block the caller.
func runShortCommand(timeout time.Duration, name string, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	return exec.CommandContext(ctx, name, args...).Output()
}
