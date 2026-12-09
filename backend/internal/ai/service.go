package ai

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"os/exec"
	"path"
	"strings"
	"sync"
	"time"

	"github.com/codemap-dev/codemap/backend/internal/intel"
	"github.com/codemap-dev/codemap/backend/internal/project"
	"github.com/codemap-dev/codemap/backend/internal/store"
)

type Options struct {
	Store       *store.Store
	Projects    ProjectSource
	DataDir     string
	RuntimePath string
	Endpoint    string
	ModelPath   string
	Version     string
	Logger      *slog.Logger
}

type Manager struct {
	ctx      context.Context
	cancel   context.CancelFunc
	options  Options
	store    *store.Store
	projects ProjectSource
	logger   *slog.Logger
	cache    *Cache

	settingsMu sync.Mutex
	settings   Settings

	downloadMu     sync.Mutex
	download       DownloadStatus
	downloadCancel context.CancelFunc
	downloadDone   chan struct{}

	engineMu            sync.Mutex
	engineState         string
	enginePath          string
	engineEndpoint      string
	engineLastError     string
	engineLastUsed      time.Time
	engineCmd           *exec.Cmd
	engineDone          chan struct{}
	engineLog           *logRing
	engineCancel        context.CancelFunc
	engineVersion       string
	engineActiveBackend string
	engineAPIKey        string
	stopping            bool

	hardwareMu  sync.Mutex
	hardware    HardwareInfo
	hardwareAt  time.Time
	hardwareSet bool

	metricsMu sync.Mutex
	metrics   EngineMetrics

	sampleMu      sync.Mutex
	samplePid     int
	sampleBackend string
	sampleRAM     int64
	sampleVRAM    int64
	sampleAt      time.Time

	inferMu sync.Mutex
}

type Callbacks struct {
	OnMeta  func(Meta) error
	OnToken func(string) error
}

func New(options Options) (*Manager, error) {
	if options.Logger == nil {
		options.Logger = slog.Default()
	}
	if strings.TrimSpace(options.DataDir) == "" {
		return nil, errors.New("AI data directory is required")
	}
	ctx, cancel := context.WithCancel(context.Background())
	manager := &Manager{
		ctx: ctx, cancel: cancel, options: options,
		store: options.Store, projects: options.Projects,
		logger: options.Logger, settings: DefaultSettings(),
		engineState: "stopped",
	}
	loadCtx, loadCancel := context.WithTimeout(context.Background(), 3*time.Second)
	settings, err := LoadSettings(loadCtx, options.Store)
	loadCancel()
	if err != nil {
		options.Logger.Warn("load AI settings", "error", err)
	} else {
		manager.settings = settings
	}
	if options.Store != nil {
		cache, cacheErr := NewCache(options.Store.DB())
		if cacheErr != nil {
			options.Logger.Warn("initialize AI cache", "error", cacheErr)
		} else {
			manager.cache = cache
		}
	}
	go manager.idleLoop()
	return manager, nil
}

func (m *Manager) Close() {
	m.cancel()
	m.CancelDownload()
	m.StopEngine()
}

func (m *Manager) currentSettings() Settings {
	m.settingsMu.Lock()
	defer m.settingsMu.Unlock()
	return m.settings
}

func (m *Manager) CurrentSettings() Settings {
	return m.currentSettings()
}

func (m *Manager) UpdateSettings(ctx context.Context, settings Settings) (Settings, error) {
	previous := m.currentSettings()
	cleaned, err := SaveSettings(ctx, m.store, settings)
	if err != nil {
		return previous, err
	}
	m.settingsMu.Lock()
	m.settings = cleaned
	m.settingsMu.Unlock()
	if previous.ContextSize != cleaned.ContextSize ||
		previous.Threads != cleaned.Threads ||
		previous.RuntimePath != cleaned.RuntimePath ||
		previous.ModelID != cleaned.ModelID ||
		previous.Backend != cleaned.Backend ||
		previous.GPULayers != cleaned.GPULayers ||
		previous.BatchSize != cleaned.BatchSize ||
		previous.UBatchSize != cleaned.UBatchSize ||
		previous.Mmap != cleaned.Mmap ||
		previous.FlashAttention != cleaned.FlashAttention {
		m.StopEngine()
	}
	return cleaned, nil
}

func (m *Manager) Status(ctx context.Context) Status {
	settings := m.currentSettings()
	models := m.Models()
	status := Status{
		Experimental:  true,
		Engine:        m.engineStatus(),
		Model:         selectModelStatus(models, m.selectedModelID()),
		Models:        models,
		Hardware:      m.HardwareStatus(ctx),
		Settings:      settings,
		PromptVersion: PromptVersion,
	}
	if projectSummary := m.projects.ActiveSummary(); projectSummary != nil && m.cache != nil {
		if count, err := m.cache.Count(ctx, projectSummary.ID); err == nil {
			status.Cache.Entries = count
		}
	}
	return status
}

func (m *Manager) ClearCache(ctx context.Context) error {
	summary := m.projects.ActiveSummary()
	if summary == nil || m.cache == nil {
		return nil
	}
	return m.cache.ClearProject(ctx, summary.ID)
}

func (m *Manager) Explain(ctx context.Context, fileID string, force bool, callbacks Callbacks) (Explanation, error) {
	if !m.inferMu.TryLock() {
		return Explanation{}, ErrBusy
	}
	defer m.inferMu.Unlock()

	summary := m.projects.ActiveSummary()
	if summary == nil {
		return Explanation{}, ErrNoProject
	}
	node, err := m.projects.File(fileID)
	if err != nil || node == nil {
		return Explanation{}, ErrFile
	}
	content, err := m.projects.Content(ctx, fileID, 0, MaxContentBytes)
	if err != nil || content == nil {
		return Explanation{}, ErrFile
	}
	if content.Binary {
		return Explanation{}, ErrBinary
	}
	if strings.TrimSpace(content.Content) == "" {
		return Explanation{}, ErrEmpty
	}

	facts := Facts{
		FileID: fileID, Path: node.Path, Language: node.Language,
		Size: content.Size, Lines: content.LineCount,
		Truncated: content.Truncated, ContentBytes: len(content.Content),
		ProjectName: summary.Name, ProjectFiles: summary.Files, ProjectFolders: summary.Folders,
	}
	if folder := path.Dir(node.Path); folder != "." && folder != "/" {
		facts.Folder = folder
	}
	if symbols, symbolErr := m.projects.FileSymbols(ctx, fileID); symbolErr == nil {
		facts.Symbols = limitSymbols(symbols.Symbols, 120)
	} else {
		facts.Symbols = []intel.Symbol{}
	}
	if dependencies, dependencyErr := m.projects.FileDependencies(ctx, fileID); dependencyErr == nil {
		facts.Dependencies = limitDependencies(dependencies.Dependencies, 120)
	} else {
		facts.Dependencies = []intel.Dependency{}
	}

	contentKey := contentCacheKey(node, content)
	startedAt := time.Now().UTC().Format(time.RFC3339)
	if !force && m.cache != nil {
		if cached, ok, cacheErr := m.cache.Get(ctx, summary.ID, fileID, contentKey, ModelID, PromptVersion); cacheErr == nil && ok {
			meta := Meta{
				FileID: fileID, Path: node.Path, Cached: true,
				Model: ModelDisplayName, Facts: facts, StartedAt: startedAt,
			}
			if callbacks.OnMeta != nil {
				if err := callbacks.OnMeta(meta); err != nil {
					return Explanation{}, err
				}
			}
			if err := emitChunks(cached.Text, callbacks.OnToken); err != nil {
				return Explanation{}, err
			}
			return Explanation{
				FileID: fileID, Path: node.Path, Cached: true,
				Model: ModelDisplayName, GeneratedAt: cached.GeneratedAt,
				DurationMs: cached.DurationMs, Facts: facts,
			}, nil
		}
	}

	meta := Meta{
		FileID: fileID, Path: node.Path, Cached: false,
		Model: ModelDisplayName, Facts: facts, StartedAt: startedAt,
	}
	if callbacks.OnMeta != nil {
		if err := callbacks.OnMeta(meta); err != nil {
			return Explanation{}, err
		}
	}
	messages := buildMessages(facts, content.Content, content.Truncated)
	inferCtx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	started := time.Now()
	text, err := m.chat(inferCtx, messages, m.currentSettings(), callbacks.OnToken)
	if err != nil {
		return Explanation{}, err
	}
	duration := time.Since(started)
	if m.cache != nil {
		if cacheErr := m.cache.Put(ctx, summary.ID, fileID, contentKey, ModelID, PromptVersion, text, facts, duration); cacheErr != nil {
			m.logger.Warn("cache AI explanation", "error", cacheErr)
		}
	}
	return Explanation{
		FileID: fileID, Path: node.Path, Cached: false,
		Model: ModelDisplayName, GeneratedAt: time.Now().UTC().Format(time.RFC3339),
		DurationMs: duration.Milliseconds(), Facts: facts,
	}, nil
}

func contentCacheKey(node *project.Node, content *project.ContentResponse) string {
	sum := sha256.Sum256([]byte(content.Content))
	return fmt.Sprintf("%d:%d:%s:%s:%s", node.Size, node.MTimeNS, node.ModifiedAt, node.Language, hex.EncodeToString(sum[:]))
}

func limitSymbols(values []intel.Symbol, limit int) []intel.Symbol {
	if len(values) > limit {
		return values[:limit]
	}
	return values
}

func limitDependencies(values []intel.Dependency, limit int) []intel.Dependency {
	if len(values) > limit {
		return values[:limit]
	}
	return values
}

func emitChunks(text string, onToken func(string) error) error {
	if onToken == nil || text == "" {
		return nil
	}
	runes := []rune(text)
	const size = 2048
	for start := 0; start < len(runes); start += size {
		end := start + size
		if end > len(runes) {
			end = len(runes)
		}
		if err := onToken(string(runes[start:end])); err != nil {
			return err
		}
	}
	return nil
}
