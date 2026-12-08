package config

import (
	"flag"
	"fmt"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Release metadata is overridden at build time via -ldflags -X:
//
//	-X github.com/codemap-dev/codemap/backend/internal/config.Version=v1.2.3
//	-X github.com/codemap-dev/codemap/backend/internal/config.Commit=<sha>
//	-X github.com/codemap-dev/codemap/backend/internal/config.BuildDate=...
var (
	Version   = "dev"
	Commit    = "unknown"
	BuildDate = "unknown"
)

type Config struct {
	Addr            string
	DataPath        string
	Root            string
	Version         string
	MaxNodes        int
	MaxDepth        int
	MaxContentBytes int64
	OpenBrowser     bool
	Resume          bool
	AIRuntime       string
	AIEndpoint      string
	AIModel         string
	AIIdle          time.Duration
	Commit          string
	BuildDate       string
}

func Parse(args []string) (Config, error) {
	fs := flag.NewFlagSet("codemap", flag.ContinueOnError)
	fs.SetOutput(os.Stderr)

	defaultData, err := defaultDataPath()
	if err != nil {
		return Config{}, err
	}

	cfg := Config{Commit: Commit, BuildDate: BuildDate}
	fs.StringVar(&cfg.Addr, "addr", "127.0.0.1:8080", "local HTTP listen address (loopback only)")
	fs.StringVar(&cfg.DataPath, "data", defaultData, "SQLite database path")
	fs.StringVar(&cfg.Root, "root", "", "folder to open at startup (trusted local path)")
	fs.StringVar(&cfg.Version, "version", Version, "reported application version")
	fs.IntVar(&cfg.MaxNodes, "max-nodes", 200_000, "maximum folders + files per scan")
	fs.IntVar(&cfg.MaxDepth, "max-depth", 64, "maximum folder depth per scan")
	fs.Int64Var(&cfg.MaxContentBytes, "max-content-bytes", 512*1024, "maximum bytes returned per content request")
	fs.BoolVar(&cfg.OpenBrowser, "open", true, "open the local interface in the default browser")
	fs.BoolVar(&cfg.Resume, "resume", true, "reopen the last project when no --root is provided")
	fs.StringVar(&cfg.AIRuntime, "ai-runtime", "", "path to the llama-server binary (default: PATH)")
	fs.StringVar(&cfg.AIEndpoint, "ai-endpoint", "", "already running local llama-server endpoint (loopback only)")
	fs.StringVar(&cfg.AIModel, "ai-model", "", "path to a GGUF model (default: CodeMap data/models)")
	fs.DurationVar(&cfg.AIIdle, "ai-idle", 5*time.Minute, "unload the local AI model after this idle duration (0 disables)")

	if err := fs.Parse(args); err != nil {
		return Config{}, err
	}
	if cfg.Addr == "" {
		return Config{}, fmt.Errorf("addr cannot be empty")
	}
	if !loopbackAddr(cfg.Addr) {
		return Config{}, fmt.Errorf("addr must listen on loopback (127.0.0.1, ::1 or localhost)")
	}
	if cfg.DataPath == "" {
		return Config{}, fmt.Errorf("data path cannot be empty")
	}
	if cfg.MaxNodes < 100 || cfg.MaxNodes > 1_000_000 {
		return Config{}, fmt.Errorf("max-nodes must be between 100 and 1000000")
	}
	if cfg.MaxDepth < 1 || cfg.MaxDepth > 512 {
		return Config{}, fmt.Errorf("max-depth must be between 1 and 512")
	}
	if cfg.MaxContentBytes < 16*1024 || cfg.MaxContentBytes > 16*1024*1024 {
		return Config{}, fmt.Errorf("max-content-bytes must be between 16384 and 16777216")
	}
	if cfg.AIIdle < 0 || cfg.AIIdle > 24*time.Hour {
		return Config{}, fmt.Errorf("ai-idle must be between 0 and 24h")
	}
	if cfg.AIEndpoint != "" && !loopbackURL(cfg.AIEndpoint) {
		return Config{}, fmt.Errorf("ai-endpoint must be a loopback HTTP URL")
	}
	return cfg, nil
}

func loopbackAddr(addr string) bool {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return false
	}
	host = strings.Trim(host, "[]")
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func defaultDataPath() (string, error) {
	dir, err := os.UserConfigDir()
	if err != nil {
		dir, err = os.UserHomeDir()
		if err != nil {
			return "", fmt.Errorf("cannot resolve a data directory: %w", err)
		}
	}
	return filepath.Join(dir, "CodeMap", "codemap.db"), nil
}
func loopbackURL(raw string) bool {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" {
		return false
	}
	if parsed.Host == "" || (parsed.Path != "" && parsed.Path != "/") {
		return false
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return false
	}
	host := parsed.Hostname()
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}
