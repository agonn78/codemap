//go:build darwin

package ai

import (
	"runtime"
	"strconv"
	"strings"
	"time"
)

func detectCPUInfo() (string, int, int) {
	model := sysctlString("machdep.cpu.brand_string")
	if model == "" {
		model = sysctlString("hw.model")
	}
	physical := int(sysctlInt64("hw.physicalcpu"))
	logical := int(sysctlInt64("hw.logicalcpu"))
	if logical <= 0 {
		logical = runtime.NumCPU()
	}
	return model, physical, logical
}

func totalRAMBytes() int64 {
	return sysctlInt64("hw.memsize")
}

func cpuFeatures() (bool, bool) {
	features := strings.ToUpper(sysctlString("machdep.cpu.features") + " " +
		sysctlString("machdep.cpu.leaf7_features"))
	return strings.Contains(features, "AVX2"), strings.Contains(features, "AVX512F")
}

func detectMetal() bool {
	if runtime.GOARCH == "arm64" {
		return true
	}
	output, err := runShortCommand(4*time.Second, "system_profiler", "SPDisplaysDataType")
	if err != nil {
		return false
	}
	for _, line := range strings.Split(strings.ToLower(string(output)), "\n") {
		if !strings.Contains(line, "metal") {
			continue
		}
		if strings.Contains(line, "not supported") {
			continue
		}
		if strings.Contains(line, "supported") ||
			strings.Contains(line, "metal support") ||
			strings.Contains(line, "metal 2") ||
			strings.Contains(line, "metal 3") {
			return true
		}
	}
	return false
}

func processRSSBytes(pid int) int64 {
	if pid <= 0 {
		return 0
	}
	output, err := runShortCommand(2*time.Second, "ps", "-o", "rss=", "-p", strconv.Itoa(pid))
	if err != nil {
		return 0
	}
	kib, err := strconv.ParseInt(strings.TrimSpace(string(output)), 10, 64)
	if err != nil || kib <= 0 {
		return 0
	}
	return kib * 1024
}

func sysctlString(name string) string {
	output, err := runShortCommand(2*time.Second, "sysctl", "-n", name)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(output))
}

func sysctlInt64(name string) int64 {
	value := sysctlString(name)
	parsed, err := strconv.ParseInt(value, 10, 64)
	if err != nil {
		return 0
	}
	return parsed
}
