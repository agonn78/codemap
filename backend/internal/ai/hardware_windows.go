//go:build windows

package ai

import (
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

func detectCPUInfo() (string, int, int) {
	output, err := runShortCommand(4*time.Second, "wmic", "cpu", "get",
		"Name,NumberOfCores,NumberOfLogicalProcessors", "/format:list")
	if err != nil {
		return "", 0, runtime.NumCPU()
	}
	model := ""
	physical := 0
	logical := 0
	for _, line := range strings.Split(string(output), "\n") {
		key, value, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		key = strings.TrimSpace(key)
		value = strings.TrimSpace(value)
		switch key {
		case "Name":
			if model == "" {
				model = value
			}
		case "NumberOfCores":
			if physical == 0 {
				if count, parseErr := strconv.Atoi(value); parseErr == nil {
					physical = count
				}
			}
		case "NumberOfLogicalProcessors":
			if logical == 0 {
				if count, parseErr := strconv.Atoi(value); parseErr == nil {
					logical = count
				}
			}
		}
	}
	if logical <= 0 {
		logical = runtime.NumCPU()
	}
	return model, physical, logical
}

type memoryStatusEx struct {
	Length               uint32
	MemoryLoad           uint32
	TotalPhys            uint64
	AvailPhys            uint64
	TotalPageFile        uint64
	AvailPageFile        uint64
	TotalVirtual         uint64
	AvailVirtual         uint64
	AvailExtendedVirtual uint64
}

func totalRAMBytes() int64 {
	kernel32 := syscall.NewLazyDLL("kernel32.dll")
	proc := kernel32.NewProc("GlobalMemoryStatusEx")
	var status memoryStatusEx
	status.Length = uint32(unsafe.Sizeof(status))
	result, _, _ := proc.Call(uintptr(unsafe.Pointer(&status)))
	if result == 0 {
		return 0
	}
	return int64(status.TotalPhys)
}

func cpuFeatures() (bool, bool) {
	kernel32 := syscall.NewLazyDLL("kernel32.dll")
	proc := kernel32.NewProc("IsProcessorFeaturePresent")
	available := func(feature uintptr) bool {
		result, _, _ := proc.Call(feature)
		return result != 0
	}
	const (
		pfAVX2Instructions    = 40
		pfAVX512FInstructions = 41
	)
	return available(pfAVX2Instructions), available(pfAVX512FInstructions)
}

func detectMetal() bool {
	return false
}

// processRSSBytes uses a safe fallback on Windows: process memory sampling is
// reported as unknown (0) rather than produced by an unsafe syscall layout.
func processRSSBytes(pid int) int64 {
	return 0
}
