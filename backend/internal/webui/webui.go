package webui

import (
	"embed"
	"io/fs"
	"net/http"
	"path"
	"strings"
)

//go:embed all:dist
var embedded embed.FS

func Handler() http.Handler {
	sub, err := fs.Sub(embedded, "dist")
	if err != nil {
		return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			http.Error(w, "frontend unavailable", http.StatusInternalServerError)
		})
	}
	index, indexErr := fs.ReadFile(sub, "index.html")
	fileServer := http.FileServer(http.FS(sub))

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		cleaned := path.Clean("/" + r.URL.Path)
		relative := strings.TrimPrefix(cleaned, "/")
		if relative != "" {
			if info, err := fs.Stat(sub, relative); err == nil && !info.IsDir() {
				if strings.HasPrefix(relative, "assets/") {
					w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
				}
				if relative == "sw.js" || relative == "manifest.webmanifest" {
					w.Header().Set("Cache-Control", "no-cache")
				}
				if strings.HasSuffix(relative, ".webmanifest") {
					w.Header().Set("Content-Type", "application/manifest+json")
				}
				fileServer.ServeHTTP(w, r)
				return
			}
		}
		if indexErr != nil {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusServiceUnavailable)
			_, _ = w.Write([]byte(`<!doctype html><html lang="fr"><meta charset="utf-8"><title>CodeMap</title><body style="background:#0b0e13;color:#d8e1ed;font-family:system-ui;padding:40px"><h1>CodeMap</h1><p>Le frontend n'est pas encore compilé dans ce binaire.</p><pre>cd frontend && npm run build
cd ../backend && go build -o codemap.exe ./cmd/codemap</pre></body></html>`))
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		_, _ = w.Write(index)
	})
}
