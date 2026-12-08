package ai

import (
	"bufio"
	"bytes"
	"context"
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

func (m *Manager) resolveRuntimePath() (string, bool, string) {
	settings := m.currentSettings()
	candidates := []string{settings.RuntimePath, m.options.RuntimePath}
	for _, candidate := range candidates {
		candidate = strings.TrimSpace(candidate)
		if candidate == "" {
			continue
		}
		if fileExecutable(candidate) {
			return candidate, true, ""
		}
		return "", false, "chemin configuré introuvable : " + candidate
	}
	if path, err := exec.LookPath("llama-server"); err == nil {
		return path, true, ""
	}
	name := "llama-server"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	local := filepath.Join(m.options.DataDir, "runtime", name)
	if fileExecutable(local) {
		return local, true, ""
	}
	return "", false, "installez llama.cpp (llama-server) ou renseignez son chemin"
}

func fileExecutable(path string) bool {
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() {
		return false
	}
	if runtime.GOOS == "windows" {
		return true
	}
	return info.Mode()&0o111 != 0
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
	logTail := ""
	if m.engineLog != nil {
		logTail = m.engineLog.String()
	}
	external := m.options.Endpoint != ""
	m.engineMu.Unlock()
	if external {
		state = "ready"
	}
	runtimePath, available, detail := m.resolveRuntimePath()
	if external {
		available = true
		runtimePath = "llama-server externe"
		detail = ""
	}
	if state == "" {
		state = "stopped"
	}
	if !available {
		state = "unavailable"
		if detail != "" {
			lastError = detail
		}
	}
	settings := m.currentSettings()
	status := EngineStatus{
		Available:     available,
		External:      external,
		Kind:          "llama-server",
		Path:          runtimePath,
		State:         state,
		ModelLoaded:   state == "ready",
		LastError:     lastError,
		LogTail:       logTail,
		IdleUnloadSec: settings.IdleUnloadSeconds,
	}
	if external {
		status.Kind = "external"
	}
	if !lastUsed.IsZero() {
		status.LastUsedAt = lastUsed.UTC().Format(time.RFC3339)
	}
	return status
}

func (m *Manager) StartEngine(ctx context.Context) error {
	if m.options.Endpoint != "" {
		if err := checkHealth(ctx, strings.TrimRight(m.options.Endpoint, "/")); err != nil {
			m.setEngineError("moteur externe injoignable : " + err.Error())
			return fmt.Errorf("%w: %v", ErrEngine, err)
		}
		m.engineMu.Lock()
		m.engineState = "ready"
		m.engineLastError = ""
		m.engineLastUsed = time.Now()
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
	runtimePath, available, detail := m.resolveRuntimePath()
	if !available {
		m.engineState = "unavailable"
		m.engineLastError = detail
		m.engineMu.Unlock()
		return ErrRuntimeMissing
	}
	modelPath := m.modelPath()
	info, err := os.Stat(modelPath)
	if err != nil || !info.Mode().IsRegular() {
		m.engineState = "stopped"
		m.engineLastError = ErrModelMissing.Error()
		m.engineMu.Unlock()
		return ErrModelMissing
	}
	m.engineState = "starting"
	m.engineLastError = ""
	m.enginePath = runtimePath
	m.engineMu.Unlock()
	if err := m.spawn(ctx, runtimePath, modelPath); err != nil {
		m.setEngineError(err.Error())
		return fmt.Errorf("%w: %v", ErrEngine, err)
	}
	return nil
}

func (m *Manager) spawn(ctx context.Context, runtimePath, modelPath string) error {
	// llama.cpp versions differ slightly: try the chat template flag first and
	// retry without it when an older binary rejects the option.
	for attempt := 0; attempt < 2; attempt++ {
		withJinja := attempt == 0
		port, err := freePort()
		if err != nil {
			return err
		}
		settings := m.currentSettings()
		args := []string{
			"-m", modelPath,
			"--host", "127.0.0.1",
			"--port", strconv.Itoa(port),
			"-c", strconv.Itoa(settings.ContextSize),
		}
		if settings.Threads > 0 {
			args = append(args, "-t", strconv.Itoa(settings.Threads))
		}
		if withJinja {
			args = append(args, "--jinja")
		}
		cmd := exec.Command(runtimePath, args...)
		log := &logRing{}
		cmd.Stdout = log
		cmd.Stderr = log
		if err := cmd.Start(); err != nil {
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
		if err := waitHealthy(ctx, m.currentEndpoint(), 2*time.Minute); err == nil {
			m.engineMu.Lock()
			m.engineState = "ready"
			m.engineLastUsed = time.Now()
			m.engineLastError = ""
			m.engineMu.Unlock()
			return nil
		} else if withJinja && strings.Contains(strings.ToLower(log.String()), "argument") {
			m.stopManagedProcess()
			continue
		} else {
			m.stopManagedProcess()
			return fmt.Errorf("llama-server n'a pas démarré : %v", err)
		}
	}
	return errors.New("llama-server n'a pas démarré")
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
}

func (m *Manager) stopManagedProcess() {
	m.engineMu.Lock()
	cmd := m.engineCmd
	done := m.engineDone
	if cmd == nil || cmd.Process == nil {
		m.engineState = "stopped"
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

func waitHealthy(ctx context.Context, endpoint string, timeout time.Duration) error {
	deadline := time.Now().Add(timeout)
	var last error
	for time.Now().Before(deadline) {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		checkCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
		last = checkHealth(checkCtx, endpoint)
		cancel()
		if last == nil {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(500 * time.Millisecond):
		}
	}
	if last == nil {
		last = errors.New("délai dépassé")
	}
	return last
}

func checkHealth(ctx context.Context, endpoint string) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint+"/health", nil)
	if err != nil {
		return err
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

func (m *Manager) chat(ctx context.Context, messages []chatMessage, settings Settings, onToken func(string) error) (string, error) {
	if err := m.StartEngine(ctx); err != nil {
		return "", err
	}
	endpoint := m.currentEndpoint()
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
			if text != "" && onToken != nil {
				if err := onToken(text); err != nil {
					return result.String(), err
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
