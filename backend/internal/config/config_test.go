package config

import "testing"

func TestLoopbackValidation(t *testing.T) {
	valid := []string{
		"127.0.0.1:8080",
		"localhost:8080",
		"[::1]:8080",
	}
	for _, value := range valid {
		if !loopbackAddr(value) {
			t.Fatalf("valid address rejected: %s", value)
		}
	}
	invalid := []string{"0.0.0.0:8080", "192.168.1.10:8080", "8080", ""}
	for _, value := range invalid {
		if loopbackAddr(value) {
			t.Fatalf("remote address accepted: %s", value)
		}
	}
}

func TestParseDefaults(t *testing.T) {
	cfg, err := Parse([]string{"--data", t.TempDir() + "/db.sqlite", "--open=false"})
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Version != Version || cfg.Commit != Commit || cfg.BuildDate != BuildDate ||
		cfg.MaxNodes <= 0 || cfg.MaxContentBytes <= 0 || !cfg.Resume {
		t.Fatalf("unexpected defaults: %+v", cfg)
	}
}
