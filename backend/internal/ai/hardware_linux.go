//go:build linux

package ai

import (
	"os"
	"runtime"
	"strconv"
	"strings"
)

func detectCPUInfo() (string, int, int) {
	logical := runtime.NumCPU()
	data, err := os.ReadFile("/proc/cpuinfo")
	if err != nil {
		return "", 0, logical
	}
	model := ""
	cores := make(map[string]struct{})
	socketCores := 0
	socket := ""
	core := ""
	for _, line := range strings.Split(string(data), "\n") {
		key, value, ok := strings.Cut(line, ":")
		if !ok {
			if strings.TrimSpace(line) == "" {
				if socket != "" && core != "" {
					cores[socket+"/"+core] = struct{}{}
				}
				socket, core = "", ""
			}
			continue
		}
		key = strings.TrimSpace(key)
		value = strings.TrimSpace(value)
		switch key {
		case "model name":
			if model == "" {
				model = value
			}
		case "physical id":
			socket = value
		case "core id":
			core = value
		case "cpu cores":
			if count, parseErr := strconv.Atoi(value); parseErr == nil && count > socketCores {
				socketCores = count
			}
		}
	}
	if socket != "" && core != "" {
		cores[socket+"/"+core] = struct{}{}
	}
	physicalCores := len(cores)
	if physicalCores == 0 && socketCores > 0 {
		physicalCores = socketCores
	}
	if physicalCores == 0 {
		physicalCores = logical
	}
	return model, physicalCores, logical
}

func totalRAMBytes() int64 {
	data, err := os.ReadFile("/proc/meminfo")
	if err != nil {
		return 0
	}
	for _, line := range strings.Split(string(data), "\n") {
		if !strings.HasPrefix(line, "MemTotal:") {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) < 2 {
			return 0
		}
		kib, err := strconv.ParseInt(fields[1], 10, 64)
		if err != nil {
			return 0
		}
		return kib * 1024
	}
	return 0
}

func cpuFeatures() (bool, bool) {
	data, err := os.ReadFile("/proc/cpuinfo")
	if err != nil {
		return false, false
	}
	avx2, avx512 := false, false
	for _, line := range strings.Split(string(data), "\n") {
		if !strings.HasPrefix(line, "flags") {
			continue
		}
		for _, flag := range strings.Fields(line) {
			switch flag {
			case "avx2":
				avx2 = true
			case "avx512f":
				avx512 = true
			}
		}
		break
	}
	return avx2, avx512
}

func detectMetal() bool {
	return false
}

func processRSSBytes(pid int) int64 {
	if pid <= 0 {
		return 0
	}
	data, err := os.ReadFile("/proc/" + strconv.Itoa(pid) + "/status")
	if err != nil {
		return 0
	}
	for _, line := range strings.Split(string(data), "\n") {
		if !strings.HasPrefix(line, "VmRSS:") {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) < 2 {
			return 0
		}
		kib, err := strconv.ParseInt(fields[1], 10, 64)
		if err != nil {
			return 0
		}
		return kib * 1024
	}
	return 0
}
