package ai

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

type logRing struct {
	mu    sync.Mutex
	lines []string
}

func (l *logRing) Write(data []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	for _, line := range strings.Split(strings.TrimRight(string(data), "\n"), "\n") {
		if line == "" {
			continue
		}
		l.lines = append(l.lines, line)
		if len(l.lines) > 80 {
			l.lines = l.lines[len(l.lines)-80:]
		}
	}
	return len(data), nil
}

func (l *logRing) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	text := strings.Join(l.lines, "\n")
	if len(text) > 4000 {
		text = text[len(text)-4000:]
	}
	return text
}

func (m *Manager) currentEndpoint() string {
	m.engineMu.Lock()
	defer m.engineMu.Unlock()
	if m.options.Endpoint != "" {
		return strings.TrimRight(m.options.Endpoint, "/")
	}
	return m.engineEndpoint
}

func (m *Manager) engineStatus() EngineStatus {
	m.engineMu.Lock()
	state := m.engineState
	lastError := m.engineLastError
	lastUsed := m.engineLastUsed
	version := m.engineVersion
	activeBackend := m.engineActiveBackend
	logTail := ""
	if m.engineLog != nil {
		logTail = m.engineLog.String()
	}
	external := m.options.Endpoint != ""
	m.engineMu.Unlock()

	backend := BackendUnknown
	backendSource := ""
	bundled := false
	runtimePath := ""
	available := false
	if external {
		state = "ready"
		backend = BackendExternal
		backendSource = "configured"
		activeBackend = BackendExternal
		available = true
		runtimePath = "llama-server externe"
	} else {
		selection, detail := m.runtimeSelection()
		if selection.Path != "" {
			backend = selection.Backend
			backendSource = selection.Source
			bundled = selection.Bundled
			runtimePath = selection.Path
			available = true
		} else if detail != "" {
			lastError = detail
		}
	}
	if state == "" {
		state = "stopped"
	}
	if !external && !available {
		state = "unavailable"
	}
	settings := m.currentSettings()
	status := EngineStatus{
		Available:      available,
		External:       external,
		Kind:           "llama-server",
		Path:           runtimePath,
		State:          state,
		Backend:        backend,
		BackendSource:  backendSource,
		ActiveBackend:  activeBackend,
		Bundled:        bundled,
		RuntimeVersion: version,
		ModelLoaded:    state == "ready",
		LastError:      lastError,
		LogTail:        logTail,
		IdleUnloadSec:  settings.IdleUnloadSeconds,
	}
	if external {
		status.Kind = "external"
	}
	if !lastUsed.IsZero() {
		status.LastUsedAt = lastUsed.UTC().Format(time.RFC3339)
	}
	status.Metrics = m.engineMetricsSnapshot()
	return status
}

func (m *Manager) StartEngine(ctx context.Context) error {
	if m.options.Endpoint != "" {
		endpoint := strings.TrimRight(m.options.Endpoint, "/")
		if err := checkHealth(ctx, endpoint); err != nil {
			m.setEngineError("moteur externe injoignable : " + err.Error())
			return fmt.Errorf("%w: %v", ErrEngine, err)
		}
		m.engineMu.Lock()
		m.engineState = "ready"
		m.engineLastError = ""
		m.engineLastUsed = time.Now()
		m.engineVersion = ""
		m.engineActiveBackend = BackendExternal
		m.engineAPIKey = ""
		m.engineMu.Unlock()
		return nil
	}

	m.engineMu.Lock()
	if m.engineState == "ready" && m.engineCmd != nil {
		m.engineMu.Unlock()
		return nil
	}
	if m.engineState == "starting" {
		m.engineMu.Unlock()
		return fmt.Errorf("%w: démarrage déjà en cours", ErrEngine)
	}
	m.engineMu.Unlock()

	// Filesystem and hardware probes intentionally happen outside engineMu.
	selection, detail := m.runtimeSelection()
	if selection.Path == "" {
		m.engineMu.Lock()
		m.engineState = "unavailable"
		m.engineLastError = detail
		m.engineMu.Unlock()
		return ErrRuntimeMissing
	}
	modelPath := m.modelPath()
	info, err := os.Stat(modelPath)
	if err != nil || !info.Mode().IsRegular() {
		m.engineMu.Lock()
		m.engineState = "stopped"
		m.engineLastError = ErrModelMissing.Error()
		m.engineMu.Unlock()
		return ErrModelMissing
	}

	m.engineMu.Lock()
	if m.engineState == "ready" && m.engineCmd != nil {
		m.engineMu.Unlock()
		return nil
	}
	if m.engineState == "starting" {
		m.engineMu.Unlock()
		return fmt.Errorf("%w: démarrage déjà en cours", ErrEngine)
	}
	m.engineState = "starting"
	m.engineLastError = ""
	m.enginePath = selection.Path
	m.engineActiveBackend = ""
	m.engineMu.Unlock()

	if err := m.spawn(ctx, selection.Path, modelPath); err != nil {
		m.setEngineError(err.Error())
		return fmt.Errorf("%w: %v", ErrEngine, err)
	}
	return nil
}

type launchOptions struct {
	ModelPath      string
	Host           string
	Port           int
	ContextSize    int
	Threads        int
	Jinja          bool
	Offline        bool
	APIKey         string
	Optional       bool
	Tuning         bool
	NoUI           bool
	SingleSlot     int
	CORSOrigins    string
	GPULayers      int
	BatchSize      int
	UBatchSize     int
	Mmap           bool
	FlashAttention bool
}

func gpuLayersValue(layers int) string {
	if layers < 0 {
		return "auto"
	}
	return strconv.Itoa(layers)
}

func flashAttentionValue(enabled bool) string {
	if enabled {
		return "on"
	}
	return "off"
}

// buildRuntimeArgs is pure so the flag contract can be unit-tested without
// spawning llama-server. Core flags (model, loopback bind, API key, offline)
// are always emitted; version-dependent flags live in the optional group that
// spawn can retry without.
func buildRuntimeArgs(options launchOptions) []string {
	args := []string{
		"-m", options.ModelPath,
		"--host", options.Host,
		"--port", strconv.Itoa(options.Port),
		"-c", strconv.Itoa(options.ContextSize),
	}
	if options.Threads > 0 {
		args = append(args, "-t", strconv.Itoa(options.Threads))
	}
	if options.Offline {
		args = append(args, "--offline")
	}
	if options.APIKey != "" {
		args = append(args, "--api-key", options.APIKey)
	}
	if options.Optional {
		if options.NoUI {
			args = append(args, "--no-ui")
		}
		if options.SingleSlot > 0 {
			args = append(args, "-np", strconv.Itoa(options.SingleSlot))
		}
		if options.CORSOrigins != "" {
			args = append(args, "--cors-origins", options.CORSOrigins)
		}
		if !options.Mmap {
			args = append(args, "--load-mode", "none")
		}
	}
	if options.Tuning {
		args = append(args, "-ngl", gpuLayersValue(options.GPULayers))
		args = append(args, "-fa", flashAttentionValue(options.FlashAttention))
		if options.BatchSize > 0 {
			args = append(args, "--batch-size", strconv.Itoa(options.BatchSize))
		}
		if options.UBatchSize > 0 {
			args = append(args, "--ubatch-size", strconv.Itoa(options.UBatchSize))
		}
	}
	if options.Jinja {
		args = append(args, "--jinja")
	}
	return args
}

func argumentError(detail string) bool {
	detail = strings.ToLower(detail)
	for _, marker := range []string{"argument", "unrecognized", "unknown option", "invalid option", "invalid parameter"} {
		if strings.Contains(detail, marker) {
			return true
		}
	}
	return false
}

func (m *Manager) spawn(ctx context.Context, runtimePath, modelPath string) error {
	settings := m.currentSettings()
	apiKey, err := generateAPIKey()
	if err != nil {
		return fmt.Errorf("génération de la clé API du moteur: %w", err)
	}
	m.engineMu.Lock()
	m.engineAPIKey = apiKey
	m.engineActiveBackend = ""
	m.engineMu.Unlock()

	started := false
	defer func() {
		if started {
			return
		}
		m.engineMu.Lock()
		if m.engineAPIKey == apiKey {
			m.engineAPIKey = ""
		}
		m.engineMu.Unlock()
	}()

	// Older llama.cpp builds reject --jinja and newer optional flags. First
	// retry without the version-dependent compatibility flags, then without
	// tuning flags, then without --jinja. The API key stays in every attempt so
	// the managed server is never exposed without authentication.
	attempts := []struct {
		jinja    bool
		optional bool
		tuning   bool
	}{
		{jinja: true, optional: true, tuning: true},
		{jinja: true, optional: false, tuning: true},
		{jinja: true, optional: false, tuning: false},
		{jinja: false, optional: false, tuning: false},
	}
	var lastErr error
	for attemptIndex, attempt := range attempts {
		port, err := freePort()
		if err != nil {
			return err
		}
		options := launchOptions{
			ModelPath:      modelPath,
			Host:           "127.0.0.1",
			Port:           port,
			ContextSize:    settings.ContextSize,
			Threads:        settings.Threads,
			Jinja:          attempt.jinja,
			Offline:        true,
			APIKey:         apiKey,
			Optional:       attempt.optional,
			Tuning:         attempt.tuning,
			NoUI:           true,
			SingleSlot:     1,
			CORSOrigins:    "localhost",
			GPULayers:      settings.GPULayers,
			BatchSize:      settings.BatchSize,
			UBatchSize:     settings.UBatchSize,
			Mmap:           settings.Mmap,
			FlashAttention: settings.FlashAttention,
		}
		args := buildRuntimeArgs(options)
		cmd := exec.Command(runtimePath, args...)
		runtimeDir := filepath.Dir(runtimePath)
		cmd.Dir = runtimeDir
		cmd.Env = runtimeEnvironment(runtime.GOOS, runtimeDir, os.Environ())
		m.engineMu.Lock()
		m.engineAPIKey = apiKey
		m.engineMu.Unlock()
		log := &logRing{}
		cmd.Stdout = log
		cmd.Stderr = log
		if err := cmd.Start(); err != nil {
			lastErr = err
			if attemptIndex < len(attempts)-1 {
				continue
			}
			return err
		}
		done := make(chan struct{})
		m.engineMu.Lock()
		m.engineCmd = cmd
		m.engineLog = log
		m.engineEndpoint = fmt.Sprintf("http://127.0.0.1:%d", port)
		m.engineDone = done
		m.stopping = false
		m.engineMu.Unlock()
		go m.waitProcess(cmd, done)
		healthErr := waitHealthyOrExit(ctx, m.currentEndpoint(), apiKey, done, 2*time.Minute)
		if healthErr == nil {
			m.engineMu.Lock()
			m.engineState = "ready"
			m.engineLastUsed = time.Now()
			m.engineLastError = ""
			m.engineMu.Unlock()
			started = true
			m.resetResourceSample()
			go m.captureRuntimeInfo(runtimePath, settings.Backend, cmd, log)
			return nil
		}
		lastErr = fmt.Errorf("llama-server n'a pas démarré : %v", healthErr)
		m.stopManagedProcess()
		if argumentError(log.String()) && (attempt.optional || attempt.tuning || attempt.jinja) {
			continue
		}
		return lastErr
	}
	if lastErr == nil {
		lastErr = errors.New("llama-server n'a pas démarré")
	}
	return lastErr
}

func generateAPIKey() (string, error) {
	buffer := make([]byte, 32)
	if _, err := rand.Read(buffer); err != nil {
		return "", err
	}
	return hex.EncodeToString(buffer), nil
}

func (m *Manager) currentAPIKey() string {
	m.engineMu.Lock()
	defer m.engineMu.Unlock()
	return m.engineAPIKey
}

// captureRuntimeInfo records observability only: a runtime version and the
// best-effort active backend. --list-devices and startup logs are hints, not a
// guarantee that the binary actually offloaded layers to a GPU.
func (m *Manager) captureRuntimeInfo(runtimePath, requested string, cmd *exec.Cmd, log *logRing) {
	version := probeRuntimeVersion(runtimePath)
	active := backendFromLog(log.String(), requested)
	if active == "" {
		active = probeRuntimeBackend(runtimePath, requested)
	}
	m.engineMu.Lock()
	if m.engineCmd != cmd {
		m.engineMu.Unlock()
		return
	}
	m.engineVersion = version
	m.engineActiveBackend = active
	m.engineMu.Unlock()
}

func probeRuntimeVersion(runtimePath string) string {
	output, err := runRuntimeCommand(2*time.Second, runtimePath, "--version")
	if err != nil {
		return ""
	}
	line := strings.TrimSpace(strings.Split(string(output), "\n")[0])
	if len(line) > 200 {
		line = line[:200]
	}
	return line
}

func probeRuntimeBackend(runtimePath, requested string) string {
	if requested == BackendCPU {
		return BackendCPU
	}
	output, err := runRuntimeCommand(3*time.Second, runtimePath, "--list-devices")
	if err != nil {
		return ""
	}
	return backendFromDevices(string(output))
}

// runRuntimeCommand runs an informational runtime probe with the same working
// directory and loader path as the real server so bundled sidecar libraries are
// discoverable.
func runRuntimeCommand(timeout time.Duration, runtimePath string, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, runtimePath, args...)
	runtimeDir := filepath.Dir(runtimePath)
	cmd.Dir = runtimeDir
	cmd.Env = runtimeEnvironment(runtime.GOOS, runtimeDir, os.Environ())
	return cmd.CombinedOutput()
}

func backendFromDevices(detail string) string {
	for _, line := range strings.Split(strings.ToLower(detail), "\n") {
		line = strings.TrimSpace(line)
		switch {
		case strings.HasPrefix(line, "cuda") && strings.Contains(line, ":"):
			return BackendCUDA
		case strings.HasPrefix(line, "vulkan") && strings.Contains(line, ":"):
			return BackendVulkan
		case strings.HasPrefix(line, "metal") && strings.Contains(line, ":"):
			return BackendMetal
		}
	}
	for _, line := range strings.Split(strings.ToLower(detail), "\n") {
		if strings.HasPrefix(strings.TrimSpace(line), "cpu") {
			return BackendCPU
		}
	}
	return ""
}

func backendFromLog(detail, requested string) string {
	if requested == BackendCPU {
		return BackendCPU
	}
	detail = strings.ToLower(detail)
	switch {
	case strings.Contains(detail, "using device cuda"),
		strings.Contains(detail, "cuda0"):
		return BackendCUDA
	case strings.Contains(detail, "using device vulkan"),
		strings.Contains(detail, "vulkan0"):
		return BackendVulkan
	case strings.Contains(detail, "using device metal"),
		strings.Contains(detail, "metal0"):
		return BackendMetal
	case strings.Contains(detail, "using device cpu"),
		strings.Contains(detail, "ggml_backend_cpu"):
		return BackendCPU
	default:
		return ""
	}
}

func (m *Manager) waitProcess(cmd *exec.Cmd, done chan struct{}) {
	err := cmd.Wait()
	close(done)
	m.engineMu.Lock()
	if m.engineCmd != cmd {
		m.engineMu.Unlock()
		return
	}
	stopping := m.stopping
	m.engineCmd = nil
	m.engineCancel = nil
	m.engineEndpoint = ""
	m.engineDone = nil
	m.engineVersion = ""
	m.engineActiveBackend = ""
	m.engineAPIKey = ""
	if stopping {
		m.engineState = "stopped"
		m.engineLastError = ""
	} else {
		m.engineState = "error"
		if err != nil {
			m.engineLastError = "llama-server s'est arrêté : " + err.Error()
		} else {
			m.engineLastError = "llama-server s'est arrêté"
		}
	}
	m.engineMu.Unlock()
	m.resetResourceSample()
}

func (m *Manager) stopManagedProcess() {
	m.engineMu.Lock()
	cmd := m.engineCmd
	done := m.engineDone
	if cmd == nil || cmd.Process == nil {
		m.engineState = "stopped"
		m.engineAPIKey = ""
		m.engineActiveBackend = ""
		m.engineMu.Unlock()
		return
	}
	m.stopping = true
	m.engineMu.Unlock()
	_ = cmd.Process.Signal(os.Interrupt)
	if done != nil {
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			_ = cmd.Process.Kill()
			select {
			case <-done:
			case <-time.After(2 * time.Second):
			}
		}
	}
	m.engineMu.Lock()
	if m.engineCmd == cmd {
		m.engineCmd = nil
		m.engineDone = nil
		m.engineEndpoint = ""
	}
	m.engineState = "stopped"
	m.stopping = false
	m.engineActiveBackend = ""
	m.engineAPIKey = ""
	m.engineMu.Unlock()
}

func (m *Manager) StopEngine() {
	if m.options.Endpoint != "" {
		return
	}
	m.stopManagedProcess()
}

func (m *Manager) setEngineError(message string) {
	m.engineMu.Lock()
	m.engineState = "error"
	m.engineLastError = message
	m.engineMu.Unlock()
}

func (m *Manager) idleLoop() {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-m.ctx.Done():
			return
		case <-ticker.C:
			if m.options.Endpoint != "" {
				continue
			}
			settings := m.currentSettings()
			if settings.IdleUnloadSeconds <= 0 {
				continue
			}
			m.engineMu.Lock()
			ready := m.engineState == "ready"
			lastUsed := m.engineLastUsed
			m.engineMu.Unlock()
			if ready && !lastUsed.IsZero() && time.Since(lastUsed) >= time.Duration(settings.IdleUnloadSeconds)*time.Second {
				m.logger.Info("unloading idle AI model")
				m.stopManagedProcess()
			}
		}
	}
}

func freePort() (int, error) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer listener.Close()
	return listener.Addr().(*net.TCPAddr).Port, nil
}

// waitHealthyOrExit polls the health endpoint but returns as soon as the child
// process exits, so an unsupported flag does not cost a full timeout. The API
// key is sent on every probe.
func waitHealthyOrExit(ctx context.Context, endpoint, apiKey string, done <-chan struct{}, timeout time.Duration) error {
	deadline := time.Now().Add(timeout)
	var last error
	for time.Now().Before(deadline) {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		select {
		case <-done:
			if last != nil {
				return last
			}
			return errors.New("llama-server s'est arrêté")
		default:
		}
		checkCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
		last = checkHealthWithKey(checkCtx, endpoint, apiKey)
		cancel()
		if last == nil {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-done:
			if last != nil {
				return last
			}
			return errors.New("llama-server s'est arrêté")
		case <-time.After(500 * time.Millisecond):
		}
	}
	if last == nil {
		last = errors.New("délai dépassé")
	}
	return last
}

func checkHealth(ctx context.Context, endpoint string) error {
	return checkHealthWithKey(ctx, endpoint, "")
}

func checkHealthWithKey(ctx context.Context, endpoint, apiKey string) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint+"/health", nil)
	if err != nil {
		return err
	}
	if apiKey != "" {
		request.Header.Set("Authorization", "Bearer "+apiKey)
	}
	response, err := (&http.Client{Timeout: 2 * time.Second}).Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("santé HTTP %d", response.StatusCode)
	}
	return nil
}

type chatMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type chatRequest struct {
	Model       string        `json:"model"`
	Messages    []chatMessage `json:"messages"`
	Temperature float64       `json:"temperature"`
	TopP        float64       `json:"top_p"`
	MaxTokens   int           `json:"max_tokens"`
	Stream      bool          `json:"stream"`
	// Qwen3.5 can spend the whole budget on hidden reasoning tokens. Disable
	// it so the visible answer is complete and bounded by MaxTokens.
	ChatTemplateKwargs map[string]any `json:"chat_template_kwargs,omitempty"`
}

type chatChunk struct {
	Choices []struct {
		Delta struct {
			Content string `json:"content"`
		} `json:"delta"`
		Message struct {
			Content string `json:"content"`
		} `json:"message"`
		FinishReason string `json:"finish_reason"`
	} `json:"choices"`
	Error *struct {
		Message string `json:"message"`
	} `json:"error"`
}

type chatMetrics struct {
	started time.Time
	first   time.Time
	last    time.Time
	chunks  int
}

func (c *chatMetrics) token(text string) {
	if text == "" {
		return
	}
	now := time.Now()
	if c.first.IsZero() {
		c.first = now
	} else {
		c.last = now
	}
	c.chunks++
}

func (m *Manager) chat(ctx context.Context, messages []chatMessage, settings Settings, onToken func(string) error) (string, error) {
	if err := m.StartEngine(ctx); err != nil {
		return "", err
	}
	endpoint := m.currentEndpoint()
	metrics := chatMetrics{started: time.Now()}
	payload, err := json.Marshal(chatRequest{
		Model: "local", Messages: messages,
		Temperature: settings.Temperature, TopP: settings.TopP,
		MaxTokens: settings.MaxTokens, Stream: true,
		ChatTemplateKwargs: map[string]any{"enable_thinking": false},
	})
	if err != nil {
		return "", err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint+"/v1/chat/completions", bytes.NewReader(payload))
	if err != nil {
		return "", err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "text/event-stream")
	if apiKey := m.currentAPIKey(); apiKey != "" {
		request.Header.Set("Authorization", "Bearer "+apiKey)
	}
	response, err := (&http.Client{Transport: &http.Transport{ResponseHeaderTimeout: 2 * time.Minute}}).Do(request)
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrEngine, err)
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
		return "", fmt.Errorf("%w: HTTP %d %s", ErrEngine, response.StatusCode, strings.TrimSpace(string(body)))
	}
	var result strings.Builder
	truncated := false
	contentType := response.Header.Get("Content-Type")
	if strings.Contains(contentType, "application/json") && !strings.Contains(contentType, "event-stream") {
		var chunk chatChunk
		if err := json.NewDecoder(response.Body).Decode(&chunk); err != nil {
			return "", fmt.Errorf("%w: réponse invalide", ErrEngine)
		}
		if chunk.Error != nil {
			return "", fmt.Errorf("%w: %s", ErrEngine, chunk.Error.Message)
		}
		if len(chunk.Choices) > 0 {
			text := chunk.Choices[0].Message.Content
			if text == "" {
				text = chunk.Choices[0].Delta.Content
			}
			result.WriteString(text)
			truncated = chunk.Choices[0].FinishReason == "length"
			if text != "" {
				metrics.token(text)
				if onToken != nil {
					if err := onToken(text); err != nil {
						return result.String(), err
					}
				}
			}
		}
	} else {
		scanner := bufio.NewScanner(response.Body)
		scanner.Buffer(make([]byte, 64*1024), 2*1024*1024)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if !strings.HasPrefix(line, "data:") {
				continue
			}
			data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
			if data == "[DONE]" {
				break
			}
			var chunk chatChunk
			if err := json.Unmarshal([]byte(data), &chunk); err != nil {
				continue
			}
			if chunk.Error != nil {
				return result.String(), fmt.Errorf("%w: %s", ErrEngine, chunk.Error.Message)
			}
			if len(chunk.Choices) == 0 {
				continue
			}
			text := chunk.Choices[0].Delta.Content
			if text == "" {
				text = chunk.Choices[0].Message.Content
			}
			if chunk.Choices[0].FinishReason == "length" {
				truncated = true
			}
			if text == "" {
				continue
			}
			result.WriteString(text)
			metrics.token(text)
			if onToken != nil {
				if err := onToken(text); err != nil {
					return result.String(), err
				}
			}
		}
		if err := scanner.Err(); err != nil {
			return result.String(), fmt.Errorf("%w: flux interrompu", ErrEngine)
		}
	}
	if strings.TrimSpace(result.String()) == "" {
		return "", fmt.Errorf("%w: réponse vide", ErrEngine)
	}
	m.recordInferenceMetrics(computeInferenceMetrics(metrics.started, metrics.first, metrics.last, time.Now(), metrics.chunks))
	if truncated {
		note := "\n\n> Note : la réponse a atteint la limite de tokens et peut être incomplète. Augmentez la limite dans les paramètres AI Explain."
		result.WriteString(note)
		if onToken != nil {
			if err := onToken(note); err != nil {
				return result.String(), err
			}
		}
		m.logger.Warn("AI response reached max tokens", "maxTokens", settings.MaxTokens)
	}
	m.engineMu.Lock()
	m.engineLastUsed = time.Now()
	m.engineMu.Unlock()
	return result.String(), nil
}
