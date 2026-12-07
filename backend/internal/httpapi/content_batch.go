package httpapi

import (
	"context"
	"net/http"
	"time"

	"github.com/codemap-dev/codemap/backend/internal/project"
)

func (s *Server) handleBatchContent(w http.ResponseWriter, r *http.Request) {
	var request project.BatchContentRequest
	if err := decodeJSONBody(w, r, &request); err != nil {
		writeError(w, http.StatusBadRequest, "corps JSON invalide")
		return
	}
	if len(request.IDs) == 0 || len(request.IDs) > project.BatchContentMaxFiles {
		writeError(w, http.StatusBadRequest, "liste de fichiers invalide")
		return
	}
	if request.MaxLines < 0 || request.MaxLines > project.BatchContentMaxLines {
		writeError(w, http.StatusBadRequest, "maxLines invalide")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	items, err := s.projects.BatchContent(ctx, request.IDs, request.MaxLines)
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}
