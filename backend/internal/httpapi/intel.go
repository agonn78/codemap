package httpapi

import (
	"context"
	"net/http"
	"strings"
	"time"
)

func (s *Server) handleFileSymbols(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	response, err := s.projects.FileSymbols(ctx, r.PathValue("id"))
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, response)
}

func (s *Server) handleFileDependencies(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	response, err := s.projects.FileDependencies(ctx, r.PathValue("id"))
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, response)
}

func (s *Server) handleSymbolSearch(w http.ResponseWriter, r *http.Request) {
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	if len(query) > maxSearchQuery {
		writeError(w, http.StatusBadRequest, "requête trop longue")
		return
	}
	limit, err := intQuery(r, "limit", 50)
	if err != nil || limit <= 0 || limit > 200 {
		writeError(w, http.StatusBadRequest, "limit invalide")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	hits, err := s.projects.SearchSymbols(ctx, query, limit)
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"query": query, "total": len(hits), "results": hits})
}

func (s *Server) handleDependencyGraph(w http.ResponseWriter, r *http.Request) {
	depth, err := intQuery(r, "depth", 1)
	if err != nil || depth < 1 || depth > 4 {
		writeError(w, http.StatusBadRequest, "depth invalide")
		return
	}
	direction := r.URL.Query().Get("direction")
	if direction != "" && direction != "out" && direction != "in" && direction != "both" {
		writeError(w, http.StatusBadRequest, "direction invalide")
		return
	}
	focus := strings.TrimSpace(r.URL.Query().Get("focus"))
	if len(focus) > 256 {
		writeError(w, http.StatusBadRequest, "focus invalide")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	graph, err := s.projects.DependencyGraph(ctx, focus, direction, depth)
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, graph)
}
