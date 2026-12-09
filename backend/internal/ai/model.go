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
	"regexp"
	"runtime"
	"sort"
	"strings"
	"time"
)

const modelURL = "https://huggingface.co/" + ModelRepo + "/resolve/main/" + ModelFilename + "?download=true"

var quantizationPattern = regexp.MustCompile(`(?i)(iq[0-9]+(?:_[a-z0-9]+)*|q[0-9]+(?:_[a-z0-9]+)*|bf16|f16|f32)`)

func (m *Manager) modelsDir() string {
	return filepath.Join(m.options.DataDir, "models")
}

func (m *Manager) curatedModelPath() string {
	return filepath.Join(m.modelsDir(), ModelFilename)
}

// curatedDownloadPath keeps the historical --ai-model override: when a model
// path is configured explicitly, the curated download is written there.
func (m *Manager) curatedDownloadPath() string {
	if strings.TrimSpace(m.options.ModelPath) != "" {
		return filepath.Clean(m.options.ModelPath)
	}
	return m.curatedModelPath()
}

func normalizeModelID(raw string) string {
	id := strings.ToLower(strings.TrimSpace(raw))
	id = strings.TrimSuffix(id, ".gguf")
	if id == "" {
		return ModelID
	}
	if len(id) > 200 {
		id = id[:200]
	}
	return id
}

func modelIDFromFilename(name string) string {
	base := filepath.Base(name)
	base = strings.TrimSuffix(base, filepath.Ext(base))
	return normalizeModelID(base)
}

func detectQuantization(name string) string {
	match := quantizationPattern.FindString(filepath.Base(name))
	return strings.ToUpper(match)
}

// selectedModelID resolves the model the engine will load. An explicit
// --ai-model path wins, then the persisted selection, then the curated model.
func (m *Manager) selectedModelID() string {
	if m.options.Endpoint != "" {
		return ModelID
	}
	if strings.TrimSpace(m.options.ModelPath) != "" {
		return modelIDFromFilename(m.options.ModelPath)
	}
	return normalizeModelID(m.currentSettings().ModelID)
}

// SelectedModelID returns the effective selected model ID.
func (m *Manager) SelectedModelID() string {
	id := m.selectedModelID()
	if findModelStatus(m.Models(), id) {
		return id
	}
	return ModelID
}

func findModelStatus(models []ModelStatus, id string) bool {
	for _, model := range models {
		if model.ID == id {
			return true
		}
	}
	return false
}

func selectModelStatus(models []ModelStatus, id string) ModelStatus {
	for _, model := range models {
		if model.ID == id {
			return model
		}
	}
	for _, model := range models {
		if model.ID == ModelID {
			return model
		}
	}
	if len(models) > 0 {
		return models[0]
	}
	return ModelStatus{ID: ModelID, DisplayName: ModelDisplayName, Repo: ModelRepo, Filename: ModelFilename}
}

// canonicalModelPath returns a cleaned absolute path for identity comparisons.
// Missing files are still comparable; no disk access is performed here.
func canonicalModelPath(path string) string {
	path = strings.TrimSpace(path)
	if path == "" {
		return ""
	}
	absolute, err := filepath.Abs(path)
	if err != nil {
		return filepath.Clean(path)
	}
	absolute = filepath.Clean(absolute)
	if runtime.GOOS == "windows" {
		absolute = strings.ToLower(absolute)
	}
	return absolute
}

// Models scans the models directory, keeps the curated model visible even when
// absent, and includes an explicitly configured model path. Entries are
// deduplicated by absolute path so a configured --ai-model file is not listed
// both as the curated entry and as a scanned local model.
func (m *Manager) Models() []ModelStatus {
	selected := m.selectedModelID()
	selectedPath := canonicalModelPath(m.modelPath())
	curated := m.curatedModelStatus()
	models := []ModelStatus{curated}
	seenIDs := map[string]struct{}{curated.ID: {}}
	seenPaths := map[string]struct{}{}
	if !curated.External {
		if path := canonicalModelPath(curated.Path); path != "" {
			seenPaths[path] = struct{}{}
		}
	}

	entries, err := os.ReadDir(m.modelsDir())
	if err == nil {
		names := make([]string, 0, len(entries))
		for _, entry := range entries {
			if entry.IsDir() || !strings.EqualFold(filepath.Ext(entry.Name()), ".gguf") {
				continue
			}
			names = append(names, entry.Name())
		}
		sort.Strings(names)
		for _, name := range names {
			id := modelIDFromFilename(name)
			path := filepath.Join(m.modelsDir(), name)
			canonical := canonicalModelPath(path)
			if _, ok := seenIDs[id]; ok {
				continue
			}
			if _, ok := seenPaths[canonical]; ok {
				continue
			}
			model := m.installedModelStatus(id, name, path)
			seenIDs[id] = struct{}{}
			seenPaths[canonical] = struct{}{}
			models = append(models, model)
		}
	}

	if configured := strings.TrimSpace(m.options.ModelPath); configured != "" {
		configured = filepath.Clean(configured)
		id := modelIDFromFilename(configured)
		canonical := canonicalModelPath(configured)
		if _, ok := seenIDs[id]; !ok {
			if _, ok := seenPaths[canonical]; !ok {
				model := m.installedModelStatus(id, filepath.Base(configured), configured)
				model.Verified = true
				seenIDs[id] = struct{}{}
				seenPaths[canonical] = struct{}{}
				models = append(models, model)
			}
		}
	}

	for index := range models {
		models[index].Selected = models[index].ID == selected ||
			(selectedPath != "" && !models[index].External && canonicalModelPath(models[index].Path) == selectedPath)
	}
	return models
}

func (m *Manager) installedModelStatus(id, filename, path string) ModelStatus {
	status := ModelStatus{
		ID:           id,
		DisplayName:  strings.TrimSuffix(filename, filepath.Ext(filename)),
		Filename:     filename,
		Path:         path,
		Quantization: detectQuantization(filename),
		Download:     DownloadStatus{State: "idle"},
	}
	info, err := os.Stat(path)
	if err == nil && info.Mode().IsRegular() {
		status.Present = true
		status.Size = info.Size()
		status.Download = DownloadStatus{State: "idle", Bytes: status.Size, Total: status.Size}
	}
	return status
}

func (m *Manager) curatedModelStatus() ModelStatus {
	status := ModelStatus{
		ID: ModelID, DisplayName: ModelDisplayName, Repo: ModelRepo,
		Filename: ModelFilename, ExpectedSize: ModelSize, Curated: true,
		Quantization: detectQuantization(ModelFilename),
	}
	status.Path = m.curatedDownloadPath()
	if m.options.Endpoint != "" {
		status.Present = true
		status.Verified = true
		status.External = true
		status.Path = "llama-server externe (loopback)"
		status.Download = DownloadStatus{State: "idle"}
		return status
	}
	info, err := os.Stat(status.Path)
	if err == nil && info.Mode().IsRegular() {
		status.Present = true
		status.Size = info.Size()
		if m.options.ModelPath != "" {
			status.Verified = true
		}
		if data, readErr := os.ReadFile(status.Path + ".sha256"); readErr == nil {
			if strings.TrimSpace(string(data)) == ModelSHA256 && info.Size() == ModelSize {
				status.Verified = true
			}
		}
	}
	status.Download = m.downloadSnapshot(status.Path, status.Present)
	return status
}

func (m *Manager) modelStatus() ModelStatus {
	return selectModelStatus(m.Models(), m.selectedModelID())
}

// modelPath resolves the file the engine must load.
func (m *Manager) modelPath() string {
	if strings.TrimSpace(m.options.ModelPath) != "" {
		return filepath.Clean(m.options.ModelPath)
	}
	id := normalizeModelID(m.currentSettings().ModelID)
	if id != ModelID {
		if path := m.findModelPath(id); path != "" {
			return path
		}
		return filepath.Join(m.modelsDir(), id+".gguf")
	}
	return m.curatedDownloadPath()
}

func (m *Manager) findModelPath(id string) string {
	direct := filepath.Join(m.modelsDir(), id+".gguf")
	if info, err := os.Stat(direct); err == nil && info.Mode().IsRegular() {
		return direct
	}
	entries, err := os.ReadDir(m.modelsDir())
	if err != nil {
		return ""
	}
	for _, entry := range entries {
		if entry.IsDir() || !strings.EqualFold(filepath.Ext(entry.Name()), ".gguf") {
			continue
		}
		if modelIDFromFilename(entry.Name()) == id {
			return filepath.Join(m.modelsDir(), entry.Name())
		}
	}
	return ""
}

func (m *Manager) downloadSnapshot(path string, present bool) DownloadStatus {
	// Stat the partial file before taking the lock: no filesystem access while
	// a manager mutex is held.
	partSize := int64(0)
	if info, err := os.Stat(path + ".part"); err == nil && info.Mode().IsRegular() {
		partSize = info.Size()
	}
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
		state.Bytes = partSize
	}
	return state
}

// SelectModel stops the running engine and persists the selected model ID.
func (m *Manager) SelectModel(ctx context.Context, id string) (Settings, error) {
	id = normalizeModelID(id)
	if !findModelStatus(m.Models(), id) {
		return Settings{}, fmt.Errorf("%w: %s", ErrUnknownModel, id)
	}
	m.StopEngine()
	settings := m.currentSettings()
	settings.ModelID = id
	cleaned, err := SaveSettings(ctx, m.store, settings)
	if err != nil {
		return settings, err
	}
	m.settingsMu.Lock()
	m.settings = cleaned
	m.settingsMu.Unlock()
	return cleaned, nil
}

// DownloadModel starts the curated Hugging Face download in the background.
// An optional model ID is accepted for API symmetry; only the curated model has
// a known download URL. The request context only gates the HTTP call that
// starts the job; the download itself follows the application lifetime.
func (m *Manager) DownloadModel(ctx context.Context, ids ...string) (DownloadStatus, error) {
	id := ModelID
	if len(ids) > 0 && strings.TrimSpace(ids[0]) != "" {
		id = normalizeModelID(ids[0])
	}
	if id != ModelID {
		return DownloadStatus{}, fmt.Errorf("%w: téléchargement indisponible pour %s", ErrUnknownModel, id)
	}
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
	return m.downloadSnapshot(m.curatedDownloadPath(), false), nil
}

func (m *Manager) runDownload(ctx context.Context) {
	partPath := m.curatedDownloadPath() + ".part"
	finalPath := m.curatedDownloadPath()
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

// DeleteModel removes the curated model by default or an installed model by ID.
// It only touches files inside the models directory or the configured model
// path, never an arbitrary path.
func (m *Manager) DeleteModel(ids ...string) error {
	id := ModelID
	if len(ids) > 0 && strings.TrimSpace(ids[0]) != "" {
		id = normalizeModelID(ids[0])
	}
	models := m.Models()
	var target *ModelStatus
	for index := range models {
		if models[index].ID == id {
			target = &models[index]
			break
		}
	}
	if target == nil {
		return fmt.Errorf("%w: %s", ErrUnknownModel, id)
	}
	path := target.Path
	if target.External {
		path = m.curatedDownloadPath()
	}
	if !m.deletableModelPath(path) {
		return fmt.Errorf("suppression refusée : chemin hors du dossier modèles")
	}
	if id == ModelID {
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
	}
	m.downloadMu.Lock()
	if id == ModelID {
		m.download = DownloadStatus{State: "idle", Total: ModelSize}
	}
	m.downloadMu.Unlock()
	_ = os.Remove(path)
	_ = os.Remove(path + ".part")
	_ = os.Remove(path + ".sha256")

	if m.selectedModelID() == id && m.options.ModelPath == "" {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		settings := m.currentSettings()
		settings.ModelID = ModelID
		cleaned, err := SaveSettings(ctx, m.store, settings)
		cancel()
		if err == nil {
			m.settingsMu.Lock()
			m.settings = cleaned
			m.settingsMu.Unlock()
		}
	}
	return nil
}

func (m *Manager) deletableModelPath(path string) bool {
	if strings.TrimSpace(path) == "" {
		return false
	}
	if configured := strings.TrimSpace(m.options.ModelPath); configured != "" {
		if filepath.Clean(path) == filepath.Clean(configured) {
			return true
		}
	}
	return pathWithinDir(path, m.modelsDir())
}

func pathWithinDir(path, dir string) bool {
	absolutePath, err := filepath.Abs(path)
	if err != nil {
		return false
	}
	absoluteDir, err := filepath.Abs(dir)
	if err != nil {
		return false
	}
	relative, err := filepath.Rel(absoluteDir, absolutePath)
	if err != nil {
		return false
	}
	return relative != ".." && !strings.HasPrefix(relative, ".."+string(os.PathSeparator)) && !filepath.IsAbs(relative)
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
