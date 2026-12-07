package localnet

import "testing"

func TestAllowedHostAndOrigin(t *testing.T) {
	for _, host := range []string{"127.0.0.1:8080", "localhost:5173", "[::1]:8080", "localhost"} {
		if !AllowedHost(host) {
			t.Fatalf("expected allowed host %q", host)
		}
	}
	for _, host := range []string{"evil.example", "evil.example:8080", "192.168.1.10:8080", ""} {
		if AllowedHost(host) {
			t.Fatalf("expected rejected host %q", host)
		}
	}
	for _, origin := range []string{"", "http://localhost:5173", "http://127.0.0.1:8080"} {
		if !AllowedOrigin(origin) {
			t.Fatalf("expected allowed origin %q", origin)
		}
	}
	for _, origin := range []string{"https://evil.example", "http://192.168.1.10:8080", "not a url"} {
		if AllowedOrigin(origin) {
			t.Fatalf("expected rejected origin %q", origin)
		}
	}
}
