package ai

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const modelURL = "https://huggingface.co/" + ModelRepo + "/resolve/main/" + ModelFilename + "?download=true"

func (m *Manager) modelPath() string {
	if strings.TrimSpace(m.options.ModelPath) != "" {
		return filepath.Clean(m.options.ModelPath)
	}
	return filepath.Join(m.options.DataDir, "models", ModelFilename)
}

func (m *Manager) modelStatus() ModelStatus {
	status := ModelStatus{
		ID: ModelID, DisplayName: ModelDisplayName, Repo: ModelRepo,
		Filename: ModelFilename, ExpectedSize: ModelSize,
	}
	if m.options.Endpoint != "" {
		status.Present = true
		status.Verified = true
		status.External = true
		status.Path = "llama-server externe (loopback)"
		status.Download = DownloadStatus{State: "idle"}
		return status
	}
	path := m.modelPath()
	status.Path = path
	info, err := os.Stat(path)
	if err == nil && info.Mode().IsRegular() {
		status.Present = true
		status.Size = info.Size()
		if m.options.ModelPath != "" {
			status.Verified = true
		}
		if data, readErr := os.ReadFile(path + ".sha256"); readErr == nil {
			if strings.TrimSpace(string(data)) == ModelSHA256 && info.Size() == ModelSize {
				status.Verified = true
			}
		}
	}
	status.Download = m.downloadSnapshot(status.Present)
	return status
}

func (m *Manager) downloadSnapshot(present bool) DownloadStatus {
	m.downloadMu.Lock()
	defer m.downloadMu.Unlock()
	state := m.download
	if state.Total == 0 {
		state.Total = ModelSize
	}
	if state.State == "" {
		state.State = "idle"
	}
	if present && (state.State == "idle" || state.State == "done") {
		state.Bytes = ModelSize
		state.Total = ModelSize
	}
	if state.State == "idle" && !present {
		if info, err := os.Stat(m.modelPath() + ".part"); err == nil {
			state.Bytes = info.Size()
		}
	}
	return state
}

// DownloadModel starts the Hugging Face download in the background. The
// request context only gates the HTTP call that starts the job; the download
// itself follows the application lifetime and can be cancelled explicitly.
func (m *Manager) DownloadModel(ctx context.Context) (DownloadStatus, error) {
	m.downloadMu.Lock()
	if m.download.State == "downloading" || m.download.State == "verifying" {
		state := m.download
		m.downloadMu.Unlock()
		return state, nil
	}
	downloadCtx, cancel := context.WithCancel(m.ctx)
	m.downloadCancel = cancel
	m.download = DownloadStatus{
		State: "downloading", Total: ModelSize,
		StartedAt: time.Now().UTC().Format(time.RFC3339),
	}
	done := make(chan struct{})
	m.downloadDone = done
	m.downloadMu.Unlock()
	go func() {
		defer close(done)
		m.runDownload(downloadCtx)
	}()
	return m.downloadSnapshot(false), nil
}

func (m *Manager) runDownload(ctx context.Context) {
	partPath := m.modelPath() + ".part"
	finalPath := m.modelPath()
	fail := func(err error) {
		m.downloadMu.Lock()
		if ctx.Err() != nil {
			m.download.State = "idle"
			m.download.Error = ""
		} else {
			m.download.State = "error"
			m.download.Error = err.Error()
		}
		m.download.FinishedAt = time.Now().UTC().Format(time.RFC3339)
		m.downloadMu.Unlock()
	}
	if err := os.MkdirAll(filepath.Dir(finalPath), 0o755); err != nil {
		fail(fmt.Errorf("création du dossier modèle: %w", err))
		return
	}

	offset := int64(0)
	if info, err := os.Stat(partPath); err == nil && info.Mode().IsRegular() {
		offset = info.Size()
	}
	if offset > ModelSize {
		_ = os.Remove(partPath)
		offset = 0
	}

	request, err := http.NewRequestWithContext(ctx, http.MethodGet, modelURL, nil)
	if err != nil {
		fail(err)
		return
	}
	request.Header.Set("User-Agent", "CodeMap/"+m.options.Version)
	if offset > 0 {
		request.Header.Set("Range", fmt.Sprintf("bytes=%d-", offset))
	}
	client := &http.Client{Transport: &http.Transport{ResponseHeaderTimeout: 45 * time.Second}}
	response, err := client.Do(request)
	if err != nil {
		fail(fmt.Errorf("téléchargement du modèle: %w", err))
		return
	}
	defer response.Body.Close()

	appendMode := false
	switch response.StatusCode {
	case http.StatusOK:
		offset = 0
	case http.StatusPartialContent:
		appendMode = true
	case http.StatusRequestedRangeNotSatisfiable:
		if offset == ModelSize {
			appendMode = true
		} else {
			fail(fmt.Errorf("téléchargement refusé (%d)", response.StatusCode))
			return
		}
	default:
		fail(fmt.Errorf("téléchargement refusé (%d)", response.StatusCode))
		return
	}

	flags := os.O_CREATE | os.O_WRONLY
	if appendMode {
		flags |= os.O_APPEND
	} else {
		flags |= os.O_TRUNC
	}
	file, err := os.OpenFile(partPath, flags, 0o644)
	if err != nil {
		fail(fmt.Errorf("ouverture du fichier modèle: %w", err))
		return
	}

	written := offset
	buffer := make([]byte, 256*1024)
	lastUpdate := time.Now()
	for {
		if ctx.Err() != nil {
			_ = file.Close()
			fail(ctx.Err())
			return
		}
		read, readErr := response.Body.Read(buffer)
		if read > 0 {
			if _, writeErr := file.Write(buffer[:read]); writeErr != nil {
				_ = file.Close()
				fail(fmt.Errorf("écriture du modèle: %w", writeErr))
				return
			}
			written += int64(read)
			if time.Since(lastUpdate) >= 250*time.Millisecond {
				lastUpdate = time.Now()
				m.updateProgress(written, "downloading", "")
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			_ = file.Close()
			fail(fmt.Errorf("lecture du modèle: %w", readErr))
			return
		}
	}
	if err := file.Close(); err != nil {
		fail(fmt.Errorf("fermeture du modèle: %w", err))
		return
	}

	m.updateProgress(written, "verifying", "")
	if info, err := os.Stat(partPath); err != nil || info.Size() != ModelSize {
		fail(fmt.Errorf("taille du modèle invalide (%d octets, attendu %d)", written, ModelSize))
		return
	}
	sum, err := fileSHA256(partPath)
	if err != nil {
		fail(fmt.Errorf("vérification du modèle: %w", err))
		return
	}
	if !strings.EqualFold(sum, ModelSHA256) {
		_ = os.Remove(partPath)
		fail(fmt.Errorf("empreinte SHA-256 invalide"))
		return
	}
	if err := os.Rename(partPath, finalPath); err != nil {
		_ = os.Remove(finalPath)
		if retryErr := os.Rename(partPath, finalPath); retryErr != nil {
			fail(fmt.Errorf("installation du modèle: %w", retryErr))
			return
		}
	}
	_ = os.WriteFile(finalPath+".sha256", []byte(ModelSHA256+"\n"), 0o644)
	m.downloadMu.Lock()
	m.download = DownloadStatus{
		State: "done", Bytes: ModelSize, Total: ModelSize,
		StartedAt:  m.download.StartedAt,
		FinishedAt: time.Now().UTC().Format(time.RFC3339),
	}
	m.downloadMu.Unlock()
}

func (m *Manager) updateProgress(bytes int64, state, message string) {
	m.downloadMu.Lock()
	m.download.Bytes = bytes
	m.download.Total = ModelSize
	m.download.State = state
	if message != "" {
		m.download.Error = message
	}
	m.downloadMu.Unlock()
}

func (m *Manager) CancelDownload() {
	m.downloadMu.Lock()
	cancel := m.downloadCancel
	m.downloadCancel = nil
	if m.download.State == "downloading" || m.download.State == "verifying" {
		m.download.State = "idle"
		m.download.Error = ""
	}
	m.downloadMu.Unlock()
	if cancel != nil {
		cancel()
	}
}

func (m *Manager) DeleteModel() {
	m.CancelDownload()
	m.downloadMu.Lock()
	done := m.downloadDone
	m.downloadMu.Unlock()
	if done != nil {
		select {
		case <-done:
		case <-time.After(3 * time.Second):
		}
	}
	m.downloadMu.Lock()
	path := m.modelPath()
	m.download = DownloadStatus{State: "idle", Total: ModelSize}
	m.downloadMu.Unlock()
	_ = os.Remove(path)
	_ = os.Remove(path + ".part")
	_ = os.Remove(path + ".sha256")
}

func fileSHA256(path string) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer file.Close()
	hasher := sha256.New()
	if _, err := io.Copy(hasher, file); err != nil {
		return "", err
	}
	return hex.EncodeToString(hasher.Sum(nil)), nil
}
