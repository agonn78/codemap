package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/codemap-dev/codemap/backend/internal/ai"
)

func (s *Server) requireAI(w http.ResponseWriter) bool {
	if s.ai == nil {
		writeError(w, http.StatusServiceUnavailable, "IA locale indisponible")
		return false
	}
	return true
}

func (s *Server) handleAIStatus(w http.ResponseWriter, r *http.Request) {
	if !s.requireAI(w) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	writeJSON(w, http.StatusOK, s.ai.Status(ctx))
}

func (s *Server) handleAISettingsGet(w http.ResponseWriter, r *http.Request) {
	if !s.requireAI(w) {
		return
	}
	writeJSON(w, http.StatusOK, s.ai.CurrentSettings())
}

func (s *Server) handleAISettingsPut(w http.ResponseWriter, r *http.Request) {
	if !s.requireAI(w) {
		return
	}
	var settings ai.Settings
	if err := decodeJSONBody(w, r, &settings); err != nil {
		writeError(w, http.StatusBadRequest, "corps JSON invalide")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	cleaned, err := s.ai.UpdateSettings(ctx, settings)
	if err != nil {
		s.writeAIError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, cleaned)
}

func (s *Server) handleAIDownloadModel(w http.ResponseWriter, r *http.Request) {
	if !s.requireAI(w) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	status, err := s.ai.DownloadModel(ctx)
	if err != nil {
		s.writeAIError(w, err)
		return
	}
	writeJSON(w, http.StatusAccepted, map[string]any{"download": status})
}

func (s *Server) handleAICancelDownload(w http.ResponseWriter, r *http.Request) {
	if !s.requireAI(w) {
		return
	}
	s.ai.CancelDownload()
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok"})
}

func (s *Server) handleAIDeleteModel(w http.ResponseWriter, r *http.Request) {
	if !s.requireAI(w) {
		return
	}
	_ = s.ai.DeleteModel()
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok"})
}

func (s *Server) handleAIModels(w http.ResponseWriter, r *http.Request) {
	if !s.requireAI(w) {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"models":   s.ai.Models(),
		"selected": s.ai.SelectedModelID(),
	})
}

func (s *Server) handleAIModelDownload(w http.ResponseWriter, r *http.Request) {
	if !s.requireAI(w) {
		return
	}
	var request struct {
		ID string `json:"id"`
	}
	if err := decodeOptionalJSONBody(w, r, &request); err != nil {
		writeError(w, http.StatusBadRequest, "corps JSON invalide")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	status, err := s.ai.DownloadModel(ctx, request.ID)
	if err != nil {
		s.writeAIError(w, err)
		return
	}
	id := strings.TrimSpace(request.ID)
	if id == "" {
		id = ai.ModelID
	}
	writeJSON(w, http.StatusAccepted, map[string]any{"id": id, "download": status})
}

func (s *Server) handleAIModelSelect(w http.ResponseWriter, r *http.Request) {
	if !s.requireAI(w) {
		return
	}
	var request struct {
		ID string `json:"id"`
	}
	if err := decodeJSONBody(w, r, &request); err != nil {
		writeError(w, http.StatusBadRequest, "corps JSON invalide")
		return
	}
	if strings.TrimSpace(request.ID) == "" {
		writeError(w, http.StatusBadRequest, "id du modèle requis")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	settings, err := s.ai.SelectModel(ctx, request.ID)
	if err != nil {
		s.writeAIError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"selected": settings.ModelID,
		"settings": settings,
		"status":   s.ai.Status(ctx),
	})
}

func (s *Server) handleAIModelDelete(w http.ResponseWriter, r *http.Request) {
	if !s.requireAI(w) {
		return
	}
	var request struct {
		ID string `json:"id"`
	}
	if err := decodeOptionalJSONBody(w, r, &request); err != nil {
		writeError(w, http.StatusBadRequest, "corps JSON invalide")
		return
	}
	if err := s.ai.DeleteModel(request.ID); err != nil {
		s.writeAIError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status":   "ok",
		"selected": s.ai.SelectedModelID(),
	})
}

func (s *Server) handleAIHardware(w http.ResponseWriter, r *http.Request) {
	if !s.requireAI(w) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	refresh := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("refresh")))
	var hardware ai.HardwareInfo
	switch refresh {
	case "1", "true", "yes", "force":
		hardware = s.ai.RefreshHardware(ctx)
	default:
		hardware = s.ai.HardwareStatus(ctx)
	}
	writeJSON(w, http.StatusOK, hardware)
}

func (s *Server) handleAIStartEngine(w http.ResponseWriter, r *http.Request) {
	if !s.requireAI(w) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Minute)
	defer cancel()
	if err := s.ai.StartEngine(ctx); err != nil {
		s.writeAIError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, s.ai.Status(ctx))
}

func (s *Server) handleAIStopEngine(w http.ResponseWriter, r *http.Request) {
	if !s.requireAI(w) {
		return
	}
	s.ai.StopEngine()
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	writeJSON(w, http.StatusOK, s.ai.Status(ctx))
}

func (s *Server) handleAIClearCache(w http.ResponseWriter, r *http.Request) {
	if !s.requireAI(w) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	if err := s.ai.ClearCache(ctx); err != nil {
		s.writeAIError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok"})
}

func (s *Server) handleAIExplain(w http.ResponseWriter, r *http.Request) {
	if !s.requireAI(w) {
		return
	}
	var request struct {
		FileID string `json:"fileId"`
		Force  bool   `json:"force"`
	}
	if err := decodeJSONBody(w, r, &request); err != nil {
		writeError(w, http.StatusBadRequest, "corps JSON invalide")
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, http.StatusInternalServerError, "flux indisponible")
		return
	}
	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	send := func(event string, value any) error {
		data, err := json.Marshal(value)
		if err != nil {
			return err
		}
		if _, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, data); err != nil {
			return err
		}
		flusher.Flush()
		return nil
	}
	callbacks := ai.Callbacks{
		OnMeta:  func(meta ai.Meta) error { return send("meta", meta) },
		OnToken: func(token string) error { return send("token", map[string]string{"text": token}) },
	}
	explanation, err := s.ai.Explain(r.Context(), request.FileID, request.Force, callbacks)
	if err != nil {
		if r.Context().Err() == nil {
			_ = send("error", map[string]string{"message": aiErrorMessage(err)})
		}
		return
	}
	_ = send("done", map[string]any{
		"fileId": explanation.FileID, "path": explanation.Path,
		"cached": explanation.Cached, "model": explanation.Model,
		"generatedAt": explanation.GeneratedAt, "durationMs": explanation.DurationMs,
	})
}

func (s *Server) writeAIError(w http.ResponseWriter, err error) {
	status := http.StatusInternalServerError
	switch {
	case errors.Is(err, ai.ErrNoProject):
		status = http.StatusConflict
	case errors.Is(err, ai.ErrFile):
		status = http.StatusNotFound
	case errors.Is(err, ai.ErrUnknownModel):
		status = http.StatusNotFound
	case errors.Is(err, ai.ErrBinary), errors.Is(err, ai.ErrEmpty):
		status = http.StatusUnprocessableEntity
	case errors.Is(err, ai.ErrModelMissing), errors.Is(err, ai.ErrBusy):
		status = http.StatusConflict
	case errors.Is(err, ai.ErrRuntimeMissing), errors.Is(err, ai.ErrEngine):
		status = http.StatusServiceUnavailable
	case errors.Is(err, ai.ErrTimeout), errors.Is(err, context.DeadlineExceeded):
		status = http.StatusGatewayTimeout
	}
	writeError(w, status, aiErrorMessage(err))
}

func aiErrorMessage(err error) string {
	switch {
	case errors.Is(err, ai.ErrNoProject):
		return "Aucun projet ouvert."
	case errors.Is(err, ai.ErrFile):
		return "Fichier introuvable."
	case errors.Is(err, ai.ErrBinary):
		return "Fichier binaire : l'IA ne peut pas l'analyser."
	case errors.Is(err, ai.ErrEmpty):
		return "Fichier vide : contexte insuffisant."
	case errors.Is(err, ai.ErrModelMissing):
		return "Le modèle n'est pas installé. Téléchargez-le dans le panneau IA."
	case errors.Is(err, ai.ErrUnknownModel):
		return "Modèle IA inconnu."
	case errors.Is(err, ai.ErrRuntimeMissing):
		return "Le moteur IA embarqué (llama-server) est introuvable dans les emplacements attendus. Cette version peut être une compilation source/dev sans runtime. Vous pouvez aussi renseigner un chemin avancé dans les paramètres IA."
	case errors.Is(err, ai.ErrBusy):
		return "Une analyse IA est déjà en cours."
	case errors.Is(err, ai.ErrEngine):
		return "Le moteur IA local n'a pas répondu."
	case errors.Is(err, ai.ErrTimeout), errors.Is(err, context.DeadlineExceeded):
		return "Analyse IA expirée."
	default:
		return err.Error()
	}
}

// decodeOptionalJSONBody accepts an absent body, which keeps the legacy
// no-argument model routes working while new routes send {"id": "..."}.
func decodeOptionalJSONBody(w http.ResponseWriter, r *http.Request, destination any) error {
	if r.Body == nil || r.ContentLength == 0 {
		return nil
	}
	err := decodeJSONBody(w, r, destination)
	if errors.Is(err, io.EOF) {
		return nil
	}
	return err
}
