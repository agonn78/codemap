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
func TestAIEndpointValidation(t *testing.T) {
	valid := []string{"http://127.0.0.1:8081", "http://localhost:1234", "https://[::1]:9000"}
	for _, value := range valid {
		if !loopbackURL(value) {
			t.Fatalf("valid AI endpoint rejected: %s", value)
		}
	}
	invalid := []string{
		"http://192.168.1.4:8081", "https://api.example.com", "ftp://127.0.0.1",
		"http://user:pass@127.0.0.1:8080", "http://127.0.0.1:8080/admin",
	}
	for _, value := range invalid {
		if loopbackURL(value) {
			t.Fatalf("remote AI endpoint accepted: %s", value)
		}
	}
}
