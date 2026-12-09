package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/codemap-dev/codemap/backend/internal/ai"
	"github.com/codemap-dev/codemap/backend/internal/gitinfo"
	"github.com/codemap-dev/codemap/backend/internal/localnet"
	"github.com/codemap-dev/codemap/backend/internal/project"
	"github.com/codemap-dev/codemap/backend/internal/realtime"
	"github.com/codemap-dev/codemap/backend/internal/search"
	"github.com/codemap-dev/codemap/backend/internal/store"
)

const (
	maxBodyBytes     = 64 << 10
	maxJSONBody      = 1 << 20
	maxKeys          = 64
	maxKeyLen        = 128
	maxSearchQuery   = 256
	defaultTreeLimit = 2000
	maxTreeLimit     = 5000
)

type Options struct {
	Store     *store.Store
	Hub       *realtime.Hub
	Projects  *project.Manager
	AI        *ai.Manager
	Version   string
	Commit    string
	BuildDate string
	Static    http.Handler
	Logger    *slog.Logger
}

type Server struct {
	store     *store.Store
	hub       *realtime.Hub
	projects  *project.Manager
	ai        *ai.Manager
	version   string
	commit    string
	buildDate string
	logger    *slog.Logger
	started   time.Time
	static    http.Handler
}

func New(options Options) *Server {
	logger := options.Logger
	if logger == nil {
		logger = slog.Default()
	}
	return &Server{
		store:     options.Store,
		hub:       options.Hub,
		projects:  options.Projects,
		ai:        options.AI,
		version:   options.Version,
		commit:    options.Commit,
		buildDate: options.BuildDate,
		logger:    logger,
		started:   time.Now(),
		static:    options.Static,
	}
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", s.handleHealth)
	mux.HandleFunc("GET /api/preferences", s.handleGetPreferences)
	mux.HandleFunc("PUT /api/preferences", s.handlePutPreferences)

	mux.HandleFunc("GET /api/v1/projects", s.handleProjects)
	mux.HandleFunc("POST /api/v1/projects/open", s.handleOpenProject)
	mux.HandleFunc("POST /api/v1/projects/pick", s.handlePickProject)
	mux.HandleFunc("PUT /api/v1/projects/{id}/exclusions", s.handleExclusions)
	mux.HandleFunc("GET /api/v1/tree", s.handleTree)
	mux.HandleFunc("GET /api/v1/files/{id}", s.handleFile)
	mux.HandleFunc("GET /api/v1/files/{id}/content", s.handleFileContent)
	mux.HandleFunc("POST /api/v1/files/content", s.handleBatchContent)
	mux.HandleFunc("GET /api/v1/search", s.handleSearch)
	mux.HandleFunc("GET /api/v1/search/content", s.handleContentSearch)
	mux.HandleFunc("GET /api/v1/files/{id}/symbols", s.handleFileSymbols)
	mux.HandleFunc("GET /api/v1/files/{id}/dependencies", s.handleFileDependencies)
	mux.HandleFunc("POST /api/v1/files/{id}/reveal", s.handleRevealFile)
	mux.HandleFunc("GET /api/v1/symbols", s.handleSymbolSearch)
	mux.HandleFunc("GET /api/v1/graph/dependencies", s.handleDependencyGraph)
	mux.HandleFunc("GET /api/v1/relations/overview", s.handleRelationsOverview)
	mux.HandleFunc("GET /api/v1/relations/neighborhood", s.handleRelationsNeighborhood)
	mux.HandleFunc("GET /api/v1/ai/status", s.handleAIStatus)
	mux.HandleFunc("GET /api/v1/ai/settings", s.handleAISettingsGet)
	mux.HandleFunc("PUT /api/v1/ai/settings", s.handleAISettingsPut)
	mux.HandleFunc("POST /api/v1/ai/model/download", s.handleAIDownloadModel)
	mux.HandleFunc("POST /api/v1/ai/model/cancel", s.handleAICancelDownload)
	mux.HandleFunc("POST /api/v1/ai/model/delete", s.handleAIDeleteModel)
	mux.HandleFunc("GET /api/v1/ai/models", s.handleAIModels)
	mux.HandleFunc("POST /api/v1/ai/models/download", s.handleAIModelDownload)
	mux.HandleFunc("POST /api/v1/ai/models/select", s.handleAIModelSelect)
	mux.HandleFunc("POST /api/v1/ai/models/delete", s.handleAIModelDelete)
	mux.HandleFunc("GET /api/v1/ai/hardware", s.handleAIHardware)
	mux.HandleFunc("POST /api/v1/ai/engine/start", s.handleAIStartEngine)
	mux.HandleFunc("POST /api/v1/ai/engine/stop", s.handleAIStopEngine)
	mux.HandleFunc("POST /api/v1/ai/cache/clear", s.handleAIClearCache)
	mux.HandleFunc("POST /api/v1/ai/explain", s.handleAIExplain)
	mux.HandleFunc("GET /api/v1/index/status", s.handleIndexStatus)
	mux.HandleFunc("POST /api/v1/index/rebuild", s.handleIndexRebuild)
	mux.HandleFunc("POST /api/v1/refresh", s.handleRefresh)
	mux.HandleFunc("GET /api/v1/git/status", s.handleGitStatus)
	mux.HandleFunc("GET /api/v1/git/file", s.handleGitFile)
	mux.HandleFunc("GET /api/v1/git/commits", s.handleGitCommits)
	mux.HandleFunc("/api/", func(w http.ResponseWriter, _ *http.Request) {
		writeError(w, http.StatusNotFound, "route API inconnue")
	})
	mux.HandleFunc("/ws", s.hub.ServeWS)
	if s.static != nil {
		mux.Handle("/", s.static)
	} else {
		mux.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) {
			writeError(w, http.StatusNotFound, "interface non embarquée")
		})
	}
	return s.hostGuard(s.cors(s.securityHeaders(s.logRequests(mux))))
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if err := s.store.Ping(ctx); err != nil {
		s.logger.Error("health check failed", "error", err)
		writeError(w, http.StatusServiceUnavailable, "base de données indisponible")
		return
	}
	active := s.projects.ActiveSummary()
	writeJSON(w, http.StatusOK, map[string]any{
		"status":    "ok",
		"version":   s.version,
		"commit":    s.commit,
		"buildDate": s.buildDate,
		"uptime":    time.Since(s.started).Round(time.Second).String(),
		"clients":   s.hub.ClientCount(),
		"project":   active,
		"search":    s.projects.SearchStatus(),
		"capabilities": []string{
			"preferences", "projects", "tree", "file-content", "file-search",
			"content-search", "symbols", "dependencies", "relations", "index-status",
			"ai-status", "ai-model-download", "ai-explain",
			"git-status", "git-diff", "git-commits",
			"websocket", "filesystem-events", "embedded-ui",
		},
	})
}

func (s *Server) handleGetPreferences(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	values, err := s.store.All(ctx)
	if err != nil {
		s.logger.Error("read preferences", "error", err)
		writeError(w, http.StatusInternalServerError, "lecture des préférences impossible")
		return
	}
	writeJSON(w, http.StatusOK, values)
}

func (s *Server) handlePutPreferences(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
	decoder := json.NewDecoder(r.Body)
	decoder.UseNumber()

	var values map[string]json.RawMessage
	if err := decoder.Decode(&values); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeError(w, http.StatusRequestEntityTooLarge, "préférences trop volumineuses")
			return
		}
		writeError(w, http.StatusBadRequest, "corps JSON invalide")
		return
	}
	if values == nil {
		writeError(w, http.StatusBadRequest, "objet JSON attendu")
		return
	}
	if len(values) > maxKeys {
		writeError(w, http.StatusBadRequest, "trop de préférences")
		return
	}
	for key, raw := range values {
		if strings.TrimSpace(key) == "" || len(key) > maxKeyLen {
			writeError(w, http.StatusBadRequest, "clé de préférence invalide")
			return
		}
		if len(raw) == 0 || len(raw) > maxBodyBytes {
			writeError(w, http.StatusBadRequest, "valeur de préférence invalide")
			return
		}
	}
	if decoder.Decode(&struct{}{}) != io.EOF {
		writeError(w, http.StatusBadRequest, "un seul objet JSON est attendu")
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	if err := s.store.PutMany(ctx, values); err != nil {
		s.logger.Error("write preferences", "error", err)
		writeError(w, http.StatusInternalServerError, "écriture des préférences impossible")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "count": len(values)})
}

func (s *Server) handleProjects(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	response, err := s.projects.Projects(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "lecture des projets impossible")
		return
	}
	writeJSON(w, http.StatusOK, response)
}

func (s *Server) handlePickProject(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Minute)
	defer cancel()
	result, err := s.projects.PickAndRegister(ctx)
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleOpenProject(w http.ResponseWriter, r *http.Request) {
	var request struct {
		Token     string  `json:"token"`
		ProjectID string  `json:"projectId"`
		Path      *string `json:"path"`
	}
	if err := decodeJSONBody(w, r, &request); err != nil {
		writeError(w, http.StatusBadRequest, "corps JSON invalide")
		return
	}
	if request.Path != nil {
		writeError(w, http.StatusBadRequest, "l'API n'accepte pas de chemin absolu ; utilisez le sélecteur de dossier")
		return
	}
	if (request.Token == "") == (request.ProjectID == "") {
		writeError(w, http.StatusBadRequest, "fournir soit token, soit projectId")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Minute)
	defer cancel()

	var summary *project.ProjectSummary
	var err error
	if request.Token != "" {
		summary, err = s.projects.OpenToken(ctx, request.Token)
	} else {
		summary, err = s.projects.OpenByID(ctx, request.ProjectID)
	}
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"project": summary})
}

func (s *Server) handleExclusions(w http.ResponseWriter, r *http.Request) {
	projectID := r.PathValue("id")
	var request struct {
		Patterns []string `json:"patterns"`
	}
	if err := decodeJSONBody(w, r, &request); err != nil {
		writeError(w, http.StatusBadRequest, "corps JSON invalide")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Minute)
	defer cancel()
	summary, err := s.projects.SetExclusions(ctx, projectID, request.Patterns)
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"project": summary})
}

func (s *Server) handleTree(w http.ResponseWriter, r *http.Request) {
	offset, err := intQuery(r, "offset", 0)
	if err != nil || offset < 0 {
		writeError(w, http.StatusBadRequest, "offset invalide")
		return
	}
	limit, err := intQuery(r, "limit", defaultTreeLimit)
	if err != nil || limit <= 0 || limit > maxTreeLimit {
		writeError(w, http.StatusBadRequest, "limit invalide")
		return
	}
	page, err := s.projects.Tree(offset, limit)
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, page)
}

func (s *Server) handleFile(w http.ResponseWriter, r *http.Request) {
	node, err := s.projects.File(r.PathValue("id"))
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, node)
}

func (s *Server) handleFileContent(w http.ResponseWriter, r *http.Request) {
	offset, err := int64Query(r, "offset", 0)
	if err != nil || offset < 0 {
		writeError(w, http.StatusBadRequest, "offset invalide")
		return
	}
	limit, err := int64Query(r, "limit", 0)
	if err != nil || limit < 0 {
		writeError(w, http.StatusBadRequest, "limit invalide")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	content, err := s.projects.Content(ctx, r.PathValue("id"), offset, limit)
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, content)
}

func (s *Server) handleRevealFile(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	if err := s.projects.RevealFile(ctx, r.PathValue("id")); err != nil {
		writeProjectError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleSearch(w http.ResponseWriter, r *http.Request) {
	if r.URL.Query().Get("scope") == "content" {
		s.contentSearch(w, r)
		return
	}
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	if len(query) > maxSearchQuery {
		writeError(w, http.StatusBadRequest, "requête trop longue")
		return
	}
	ext := r.URL.Query().Get("ext")
	offset, err := intQuery(r, "offset", 0)
	if err != nil || offset < 0 {
		writeError(w, http.StatusBadRequest, "offset invalide")
		return
	}
	limit, err := intQuery(r, "limit", 50)
	if err != nil || limit <= 0 || limit > 200 {
		writeError(w, http.StatusBadRequest, "limit invalide")
		return
	}
	response, err := s.projects.Search(query, ext, offset, limit)
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, response)
}

func (s *Server) handleContentSearch(w http.ResponseWriter, r *http.Request) {
	s.contentSearch(w, r)
}

func (s *Server) contentSearch(w http.ResponseWriter, r *http.Request) {
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	if query == "" || len(query) > maxSearchQuery {
		writeError(w, http.StatusBadRequest, "requête invalide")
		return
	}
	offset, err := intQuery(r, "offset", 0)
	if err != nil || offset < 0 || offset > 1_000 {
		writeError(w, http.StatusBadRequest, "offset invalide")
		return
	}
	limit, err := intQuery(r, "limit", 50)
	if err != nil || limit <= 0 || limit > 100 {
		writeError(w, http.StatusBadRequest, "limit invalide")
		return
	}
	folder := strings.Trim(r.URL.Query().Get("folder"), "/")
	if folder != "" {
		if err := project.ValidateRelative(folder); err != nil {
			writeError(w, http.StatusBadRequest, "dossier invalide")
			return
		}
	}
	regex := r.URL.Query().Get("regex") == "true" || r.URL.Query().Get("mode") == "regex"
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	response, err := s.projects.SearchContent(ctx, query, search.Options{
		Ext:      r.URL.Query().Get("ext"),
		Language: r.URL.Query().Get("language"),
		Folder:   folder,
		Limit:    limit,
		Offset:   offset,
		Regex:    regex,
	})
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, response)
}

func (s *Server) handleIndexStatus(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.projects.SearchStatus())
}

func (s *Server) handleIndexRebuild(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	status, err := s.projects.RebuildSearch(ctx)
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusAccepted, status)
}

func (s *Server) handleRefresh(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Minute)
	defer cancel()
	summary, err := s.projects.Refresh(ctx)
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"project": summary})
}

// gitService resolves the active project root outside the manager lock. Git is
// only invoked by the read-only methods of gitinfo; no repository state is
// modified.
func (s *Server) gitService(w http.ResponseWriter) (*gitinfo.Service, bool) {
	active := s.projects.ActiveSummary()
	if active == nil {
		writeError(w, http.StatusConflict, "aucun projet ouvert")
		return nil, false
	}
	root, err := s.projects.RootForProject(active.ID)
	if err != nil {
		writeProjectError(w, err)
		return nil, false
	}
	return gitinfo.New(root), true
}

func (s *Server) handleGitStatus(w http.ResponseWriter, r *http.Request) {
	service, ok := s.gitService(w)
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	snapshot, err := service.Status(ctx)
	if err != nil {
		s.writeGitError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, snapshot)
}

func (s *Server) handleGitFile(w http.ResponseWriter, r *http.Request) {
	path := r.URL.Query().Get("path")
	if path == "" {
		writeError(w, http.StatusBadRequest, "paramètre path obligatoire")
		return
	}
	if err := gitinfo.ValidatePath(path); err != nil {
		writeError(w, http.StatusBadRequest, "chemin invalide")
		return
	}
	service, ok := s.gitService(w)
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 25*time.Second)
	defer cancel()
	diff, err := service.Diff(ctx, path)
	if err != nil {
		s.writeGitError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, diff)
}

func (s *Server) handleGitCommits(w http.ResponseWriter, r *http.Request) {
	limit, err := intQuery(r, "limit", 20)
	if err != nil || limit <= 0 || limit > 50 {
		writeError(w, http.StatusBadRequest, "limit invalide")
		return
	}
	service, ok := s.gitService(w)
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	commits, err := service.Commits(ctx, limit)
	if err != nil {
		s.writeGitError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, commits)
}

func (s *Server) writeGitError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, gitinfo.ErrGitUnavailable):
		writeError(w, http.StatusNotImplemented, "git indisponible sur cette machine")
	case errors.Is(err, gitinfo.ErrInvalidPath):
		writeError(w, http.StatusBadRequest, "chemin invalide")
	case errors.Is(err, context.DeadlineExceeded), errors.Is(err, context.Canceled):
		writeError(w, http.StatusGatewayTimeout, "opération git expirée")
	default:
		s.logger.Error("git request failed", "error", err)
		writeError(w, http.StatusInternalServerError, "erreur interne")
	}
}

func (s *Server) cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if !localnet.AllowedOrigin(origin) {
			writeError(w, http.StatusForbidden, "origine non autorisée")
			return
		}
		if origin != "" {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Vary", "Origin")
		}
		w.Header().Set("Access-Control-Allow-Methods", "GET, PUT, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		w.Header().Set("Access-Control-Max-Age", "600")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

const contentSecurityPolicy = "default-src 'self'; script-src 'self' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws://127.0.0.1:* ws://localhost:*; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"

func (s *Server) securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Cross-Origin-Opener-Policy", "same-origin")
		w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
		w.Header().Set("Content-Security-Policy", contentSecurityPolicy)
		next.ServeHTTP(w, r)
	})
}

func (s *Server) hostGuard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !localnet.AllowedHost(r.Host) {
			writeError(w, http.StatusForbidden, "hôte non autorisé")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		started := time.Now()
		next.ServeHTTP(w, r)
		if !strings.HasPrefix(r.URL.Path, "/ws") {
			s.logger.Debug("http request", "method", r.Method, "path", r.URL.Path, "duration", time.Since(started))
		}
	})
}

func decodeJSONBody(w http.ResponseWriter, r *http.Request, destination any) error {
	if contentType := strings.ToLower(strings.TrimSpace(r.Header.Get("Content-Type"))); contentType != "" &&
		!strings.HasPrefix(contentType, "application/json") {
		return errors.New("content-type must be application/json")
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxJSONBody)
	decoder := json.NewDecoder(r.Body)
	if err := decoder.Decode(destination); err != nil {
		return err
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		return fmt.Errorf("un seul objet JSON est attendu")
	}
	return nil
}

func intQuery(r *http.Request, name string, fallback int) (int, error) {
	raw := r.URL.Query().Get(name)
	if raw == "" {
		return fallback, nil
	}
	value, err := strconv.Atoi(raw)
	if err != nil {
		return 0, err
	}
	return value, nil
}

func int64Query(r *http.Request, name string, fallback int64) (int64, error) {
	raw := r.URL.Query().Get(name)
	if raw == "" {
		return fallback, nil
	}
	value, err := strconv.ParseInt(raw, 10, 64)
	if err != nil {
		return 0, err
	}
	return value, nil
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func writeProjectError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, project.ErrNoProject):
		writeError(w, http.StatusConflict, "aucun projet ouvert")
	case errors.Is(err, project.ErrNotFound), errors.Is(err, store.ErrProjectNotFound):
		writeError(w, http.StatusNotFound, "élément introuvable ou supprimé")
	case errors.Is(err, project.ErrForbidden):
		writeError(w, http.StatusForbidden, "accès refusé")
	case errors.Is(err, project.ErrToken):
		writeError(w, http.StatusForbidden, "token expiré ou invalide")
	case errors.Is(err, project.ErrSearch):
		writeError(w, http.StatusServiceUnavailable, "index de recherche indisponible")
	case errors.Is(err, project.ErrUnsupported):
		writeError(w, http.StatusNotImplemented, "action non disponible sur cette plateforme")
	case errors.Is(err, project.ErrInvalid):
		writeError(w, http.StatusBadRequest, err.Error())
	case errors.Is(err, project.ErrTooLarge):
		writeError(w, http.StatusRequestEntityTooLarge, "fichier trop volumineux")
	case errors.Is(err, context.DeadlineExceeded):
		writeError(w, http.StatusGatewayTimeout, "opération expirée")
	default:
		writeError(w, http.StatusInternalServerError, "erreur interne")
	}
}
