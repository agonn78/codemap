package main

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/codemap-dev/codemap/backend/internal/ai"
	"github.com/codemap-dev/codemap/backend/internal/browser"
	"github.com/codemap-dev/codemap/backend/internal/config"
	"github.com/codemap-dev/codemap/backend/internal/httpapi"
	"github.com/codemap-dev/codemap/backend/internal/project"
	"github.com/codemap-dev/codemap/backend/internal/realtime"
	"github.com/codemap-dev/codemap/backend/internal/store"
	"github.com/codemap-dev/codemap/backend/internal/webui"
)

func main() {
	if err := run(); err != nil {
		slog.Error("codemap stopped", "error", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Parse(os.Args[1:])
	if err != nil {
		return err
	}
	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	preferences, err := store.Open(cfg.DataPath)
	if err != nil {
		return err
	}
	defer func() {
		if closeErr := preferences.Close(); closeErr != nil {
			logger.Warn("close store", "error", closeErr)
		}
	}()

	hub := realtime.NewHub(logger)
	defer hub.Close()

	projects := project.NewManager(ctx, preferences, hub, logger, project.ManagerOptions{
		MaxNodes:          cfg.MaxNodes,
		MaxDepth:          cfg.MaxDepth,
		ContentChunkBytes: cfg.MaxContentBytes,
	})
	defer projects.Close()

	aiManager, err := ai.New(ai.Options{
		Store:       preferences,
		Projects:    projects,
		DataDir:     filepath.Dir(cfg.DataPath),
		RuntimePath: cfg.AIRuntime,
		Endpoint:    cfg.AIEndpoint,
		ModelPath:   cfg.AIModel,
		Version:     cfg.Version,
		Logger:      logger,
	})
	if err != nil {
		return err
	}
	defer aiManager.Close()

	if cfg.Root != "" {
		summary, openErr := projects.OpenPath(ctx, cfg.Root, nil)
		if openErr != nil {
			return openErr
		}
		logger.Info("project opened", "name", summary.Name, "root", summary.Root, "files", summary.Files)
	} else if cfg.Resume {
		if records, listErr := preferences.ListProjects(ctx, 1); listErr == nil && len(records) > 0 {
			if summary, openErr := projects.OpenPath(ctx, records[0].Root, nil); openErr == nil {
				logger.Info("last project resumed", "name", summary.Name, "files", summary.Files)
			} else {
				logger.Warn("cannot resume last project", "path", records[0].Root, "error", openErr)
			}
		}
	}

	api := httpapi.New(httpapi.Options{
		Store:     preferences,
		Hub:       hub,
		Projects:  projects,
		AI:        aiManager,
		Version:   cfg.Version,
		Commit:    cfg.Commit,
		BuildDate: cfg.BuildDate,
		Static:    webui.Handler(),
		Logger:    logger,
	})
	server := &http.Server{
		Handler:           api.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      6 * time.Minute,
		MaxHeaderBytes:    64 << 10,
		IdleTimeout:       60 * time.Second,
	}

	listener, err := net.Listen("tcp", cfg.Addr)
	if err != nil {
		return err
	}
	url := "http://" + cfg.Addr
	logger.Info("codemap listening", "addr", cfg.Addr, "version", cfg.Version, "commit", cfg.Commit, "buildDate", cfg.BuildDate, "data", cfg.DataPath, "url", url)

	serverErrors := make(chan error, 1)
	go func() { serverErrors <- server.Serve(listener) }()

	if cfg.OpenBrowser {
		go func() {
			time.Sleep(350 * time.Millisecond)
			if openErr := browser.Open(url); openErr != nil {
				logger.Warn("cannot open browser", "error", openErr)
			}
		}()
	}

	select {
	case <-ctx.Done():
		logger.Info("shutdown requested")
	case serveErr := <-serverErrors:
		if !errors.Is(serveErr, http.ErrServerClosed) {
			return serveErr
		}
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		return err
	}
	return nil
}
