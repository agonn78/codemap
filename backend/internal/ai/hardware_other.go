//go:build !linux && !darwin && !windows

package ai

import "runtime"

func detectCPUInfo() (string, int, int) {
	return "", runtime.NumCPU(), runtime.NumCPU()
}

func totalRAMBytes() int64 {
	return 0
}

func cpuFeatures() (bool, bool) {
	return false, false
}

func detectMetal() bool {
	return false
}

func processRSSBytes(pid int) int64 {
	return 0
}
