package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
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
	s.ai.DeleteModel()
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok"})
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
	case errors.Is(err, ai.ErrRuntimeMissing):
		return "llama-server est introuvable. Installez llama.cpp ou renseignez son chemin dans les paramètres IA."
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
