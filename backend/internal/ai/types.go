package ai

import (
	"context"
	"errors"

	"github.com/codemap-dev/codemap/backend/internal/intel"
	"github.com/codemap-dev/codemap/backend/internal/project"
)

const (
	ModelID          = "qwen3.5-2b-q5_k_m"
	ModelDisplayName = "Qwen3.5-2B · Q5_K_M"
	ModelRepo        = "unsloth/Qwen3.5-2B-GGUF"
	ModelFilename    = "Qwen3.5-2B-Q5_K_M.gguf"
	ModelSHA256      = "1885b3a9195f8cc09da9a7a7a75afdc1e8d5cbf9fc4a499c3961dddea37098ac"
	ModelSize        = int64(1435238656)
	PromptVersion    = "ai-explain-v2"
	DefaultContext   = 8192
	MaxContentBytes  = 24 * 1024
)

var (
	ErrNoProject      = errors.New("aucun projet ouvert")
	ErrFile           = errors.New("fichier introuvable")
	ErrBinary         = errors.New("fichier binaire non analysable")
	ErrEmpty          = errors.New("fichier vide : contexte insuffisant")
	ErrModelMissing   = errors.New("modèle IA non installé")
	ErrRuntimeMissing = errors.New("moteur llama-server introuvable")
	ErrEngine         = errors.New("moteur d'inférence indisponible")
	ErrBusy           = errors.New("une analyse IA est déjà en cours")
	ErrTimeout        = errors.New("analyse IA expirée")
)

// Settings are persisted in the preferences table under ai.settings.
type Settings struct {
	Temperature       float64 `json:"temperature"`
	TopP              float64 `json:"topP"`
	MaxTokens         int     `json:"maxTokens"`
	ContextSize       int     `json:"contextSize"`
	Threads           int     `json:"threads"`
	IdleUnloadSeconds int     `json:"idleUnloadSeconds"`
	RuntimePath       string  `json:"runtimePath"`
}

func DefaultSettings() Settings {
	return Settings{
		Temperature:       0.2,
		TopP:              0.9,
		MaxTokens:         1400,
		ContextSize:       DefaultContext,
		Threads:           0,
		IdleUnloadSeconds: 300,
	}
}

type DownloadStatus struct {
	State      string `json:"state"`
	Bytes      int64  `json:"bytes"`
	Total      int64  `json:"total"`
	Error      string `json:"error,omitempty"`
	StartedAt  string `json:"startedAt,omitempty"`
	FinishedAt string `json:"finishedAt,omitempty"`
}

type ModelStatus struct {
	ID           string         `json:"id"`
	DisplayName  string         `json:"displayName"`
	Repo         string         `json:"repo"`
	Filename     string         `json:"filename"`
	Path         string         `json:"path"`
	Present      bool           `json:"present"`
	Verified     bool           `json:"verified"`
	External     bool           `json:"external"`
	Size         int64          `json:"size"`
	ExpectedSize int64          `json:"expectedSize"`
	Download     DownloadStatus `json:"download"`
}

type EngineStatus struct {
	Available     bool   `json:"available"`
	External      bool   `json:"external"`
	Kind          string `json:"kind"`
	Path          string `json:"path,omitempty"`
	State         string `json:"state"`
	ModelLoaded   bool   `json:"modelLoaded"`
	LastError     string `json:"lastError,omitempty"`
	LastUsedAt    string `json:"lastUsedAt,omitempty"`
	LogTail       string `json:"logTail,omitempty"`
	IdleUnloadSec int    `json:"idleUnloadSeconds"`
}

type CacheStatus struct {
	Entries int `json:"entries"`
}

type Status struct {
	Experimental  bool         `json:"experimental"`
	Engine        EngineStatus `json:"engine"`
	Model         ModelStatus  `json:"model"`
	Settings      Settings     `json:"settings"`
	Cache         CacheStatus  `json:"cache"`
	PromptVersion string       `json:"promptVersion"`
}

// Facts are the static observations that are shown separately from the model
// interpretation in the UI and embedded in the prompt.
type Facts struct {
	FileID         string             `json:"fileId"`
	Path           string             `json:"path"`
	Language       string             `json:"language"`
	Size           int64              `json:"size"`
	Lines          int                `json:"lines"`
	Truncated      bool               `json:"truncated"`
	ContentBytes   int                `json:"contentBytes"`
	Symbols        []intel.Symbol     `json:"symbols"`
	Dependencies   []intel.Dependency `json:"dependencies"`
	ProjectName    string             `json:"projectName"`
	ProjectFiles   int                `json:"projectFiles"`
	ProjectFolders int                `json:"projectFolders"`
	Folder         string             `json:"folder,omitempty"`
}

type Meta struct {
	FileID    string `json:"fileId"`
	Path      string `json:"path"`
	Cached    bool   `json:"cached"`
	Model     string `json:"model"`
	Facts     Facts  `json:"facts"`
	StartedAt string `json:"startedAt"`
}

type Explanation struct {
	FileID      string `json:"fileId"`
	Path        string `json:"path"`
	Cached      bool   `json:"cached"`
	Model       string `json:"model"`
	GeneratedAt string `json:"generatedAt"`
	DurationMs  int64  `json:"durationMs"`
	Facts       Facts  `json:"facts"`
}

// ProjectSource is the narrow project-manager surface AI Explain needs.
type ProjectSource interface {
	ActiveSummary() *project.ProjectSummary
	File(id string) (*project.Node, error)
	Content(ctx context.Context, id string, offset, limit int64) (*project.ContentResponse, error)
	FileSymbols(ctx context.Context, fileID string) (project.SymbolResponse, error)
	FileDependencies(ctx context.Context, fileID string) (project.DependencyResponse, error)
}
