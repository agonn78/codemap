package ai

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

// runtimeSelection is the result of locating a llama-server binary.
type runtimeSelection struct {
	Path    string
	Backend string
	Source  string // configured | bundled | path
	Bundled bool
}

type runtimeLayout struct {
	Path    string
	Backend string
}

type runtimePickOptions struct {
	GOOS        string
	DataDir     string
	ExeDir      string
	Configured  []string
	Backend     string
	Recommended string
	Exists      func(string) bool
	LookPath    func(string) (string, error)
}

// normalizeBackend returns one of auto/cpu/cuda/vulkan/metal.
func normalizeBackend(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case BackendCPU, BackendCUDA, BackendVulkan, BackendMetal:
		return strings.ToLower(strings.TrimSpace(raw))
	default:
		return BackendAuto
	}
}

func runtimeBinaryName(goos string) string {
	if goos == "windows" {
		return DefaultRuntimeName + ".exe"
	}
	return DefaultRuntimeName
}

// runtimeLayouts builds the bundled search order: for each root, the selected
// backend directories first, then the generic runtime directory.
func runtimeLayouts(dataDir, exeDir, backend, recommended, goos string) []runtimeLayout {
	name := runtimeBinaryName(goos)
	backends := []string{}
	if backend == BackendAuto {
		if recommended != "" {
			backends = append(backends, recommended)
		}
		if recommended != BackendCPU {
			backends = append(backends, BackendCPU)
		}
	} else {
		backends = append(backends, backend)
	}

	seen := make(map[string]struct{})
	var layouts []runtimeLayout
	add := func(path, backendName string) {
		path = filepath.Clean(path)
		if _, ok := seen[path]; ok {
			return
		}
		seen[path] = struct{}{}
		layouts = append(layouts, runtimeLayout{Path: path, Backend: backendName})
	}
	for _, root := range []string{dataDir, exeDir} {
		if strings.TrimSpace(root) == "" {
			continue
		}
		for _, candidateBackend := range backends {
			add(filepath.Join(root, "runtime", candidateBackend, name), candidateBackend)
		}
		add(filepath.Join(root, "runtime", name), BackendUnknown)
	}
	return layouts
}

// backendFromRuntimePath derives a best-effort backend label from conventional
// runtime layouts such as <root>/runtime/cuda/llama-server. It never proves the
// binary uses that backend; ActiveBackend remains the observed value.
func backendFromRuntimePath(path string) string {
	directory := filepath.Dir(path)
	for depth := 0; depth < 2; depth++ {
		switch strings.ToLower(filepath.Base(directory)) {
		case BackendCPU:
			return BackendCPU
		case BackendCUDA:
			return BackendCUDA
		case BackendVulkan:
			return BackendVulkan
		case BackendMetal:
			return BackendMetal
		}
		parent := filepath.Dir(directory)
		if parent == directory {
			break
		}
		directory = parent
	}
	return ""
}

func resolveRuntimeBackend(layoutBackend, path, setting, recommended string) string {
	if layoutBackend != "" && layoutBackend != BackendUnknown {
		return layoutBackend
	}
	if backend := backendFromRuntimePath(path); backend != "" {
		return backend
	}
	if setting != "" && setting != BackendAuto {
		return setting
	}
	if recommended != "" {
		return recommended
	}
	return BackendUnknown
}

// pickRuntime applies the configured/bundled/PATH precedence without touching
// the filesystem itself, which keeps the selection testable with fakes.
func pickRuntime(options runtimePickOptions) (runtimeSelection, string) {
	for _, candidate := range options.Configured {
		candidate = strings.TrimSpace(candidate)
		if candidate == "" {
			continue
		}
		if options.Exists(candidate) {
			return runtimeSelection{
				Path:    candidate,
				Backend: resolveRuntimeBackend("", candidate, options.Backend, options.Recommended),
				Source:  "configured",
			}, ""
		}
		return runtimeSelection{}, "chemin configuré introuvable : " + candidate
	}

	for _, layout := range runtimeLayouts(options.DataDir, options.ExeDir, options.Backend, options.Recommended, options.GOOS) {
		if options.Exists(layout.Path) {
			return runtimeSelection{
				Path:    layout.Path,
				Backend: resolveRuntimeBackend(layout.Backend, layout.Path, options.Backend, options.Recommended),
				Source:  "bundled",
				Bundled: true,
			}, ""
		}
	}

	if options.LookPath != nil {
		if path, err := options.LookPath(DefaultRuntimeName); err == nil && path != "" {
			return runtimeSelection{
				Path:    path,
				Backend: resolveRuntimeBackend("", path, options.Backend, options.Recommended),
				Source:  "path",
			}, ""
		}
	}
	return runtimeSelection{}, "moteur IA embarqué (llama-server) introuvable dans les emplacements attendus ; cette version peut être une compilation source/dev sans runtime. Renseignez un chemin avancé dans les paramètres IA si nécessaire."
}

func (m *Manager) runtimeSelection() (runtimeSelection, string) {
	settings := m.currentSettings()
	backend := normalizeBackend(settings.Backend)
	recommended := ""
	if backend == BackendAuto {
		recommended = m.HardwareStatus(m.ctx).RecommendedBackend
	}
	exeDir := ""
	if executable, err := os.Executable(); err == nil {
		exeDir = filepath.Dir(executable)
	}
	return pickRuntime(runtimePickOptions{
		GOOS:        runtime.GOOS,
		DataDir:     m.options.DataDir,
		ExeDir:      exeDir,
		Configured:  []string{settings.RuntimePath, m.options.RuntimePath},
		Backend:     backend,
		Recommended: recommended,
		Exists:      fileExecutable,
		LookPath:    exec.LookPath,
	})
}

func fileExecutable(path string) bool {
	if strings.TrimSpace(path) == "" {
		return false
	}
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() {
		return false
	}
	if runtime.GOOS == "windows" {
		return true
	}
	return info.Mode()&0o111 != 0
}

func loaderPathKey(goos string) string {
	switch goos {
	case "linux":
		return "LD_LIBRARY_PATH"
	case "darwin":
		return "DYLD_LIBRARY_PATH"
	case "windows":
		return "PATH"
	default:
		return "PATH"
	}
}

func loaderPathSeparator(goos string) string {
	if goos == "windows" {
		return ";"
	}
	return ":"
}

// runtimeEnvironment prepends the runtime directory to the platform loader
// path so bundled sidecar libraries (libggml, libllama, CUDA/Vulkan shims) are
// found next to llama-server. The rest of the environment is preserved.
//
// On Windows, official llama.cpp builds also require the Microsoft Visual C++
// runtime DLLs; CodeMap does not bundle them and makes no self-contained claim.
func runtimeEnvironment(goos, runtimeDir string, environ []string) []string {
	if strings.TrimSpace(runtimeDir) == "" {
		return append([]string(nil), environ...)
	}
	key := loaderPathKey(goos)
	prefix := key + "="
	existing := ""
	result := make([]string, 0, len(environ)+1)
	for _, entry := range environ {
		name, value, ok := strings.Cut(entry, "=")
		if !ok {
			result = append(result, entry)
			continue
		}
		matches := name == key
		if goos == "windows" {
			matches = strings.EqualFold(name, key)
		}
		if matches {
			existing = value
			continue
		}
		result = append(result, entry)
	}
	value := runtimeDir
	if existing != "" {
		value = runtimeDir + loaderPathSeparator(goos) + existing
	}
	return append(result, prefix+value)
}
