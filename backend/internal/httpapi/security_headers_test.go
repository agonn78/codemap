package httpapi

import (
	"net/http"
	"strings"
	"testing"
)

func TestSecurityHeadersAndHostGuard(t *testing.T) {
	ts, _, _ := newProjectAPI(t)

	response, err := http.Get(ts.URL + "/api/health")
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if got := response.Header.Get("X-Content-Type-Options"); got != "nosniff" {
		t.Fatalf("nosniff: %q", got)
	}
	if got := response.Header.Get("Content-Security-Policy"); got == "" {
		t.Fatal("missing Content-Security-Policy")
	}
	if got := response.Header.Get("Referrer-Policy"); got != "no-referrer" {
		t.Fatalf("referrer policy: %q", got)
	}

	evil, err := http.NewRequest(http.MethodGet, ts.URL+"/api/health", nil)
	if err != nil {
		t.Fatal(err)
	}
	evil.Header.Set("Origin", "https://evil.example")
	evilResponse, err := http.DefaultClient.Do(evil)
	if err != nil {
		t.Fatal(err)
	}
	evilResponse.Body.Close()
	if evilResponse.StatusCode != http.StatusForbidden {
		t.Fatalf("origin guard: got %d, want 403", evilResponse.StatusCode)
	}

	textBody, err := http.NewRequest(http.MethodPost, ts.URL+"/api/v1/projects/open", strings.NewReader("{}"))
	if err != nil {
		t.Fatal(err)
	}
	textBody.Header.Set("Content-Type", "text/plain")
	textResponse, err := http.DefaultClient.Do(textBody)
	if err != nil {
		t.Fatal(err)
	}
	textResponse.Body.Close()
	if textResponse.StatusCode != http.StatusBadRequest {
		t.Fatalf("content-type guard: got %d, want 400", textResponse.StatusCode)
	}

	request, err := http.NewRequest(http.MethodGet, ts.URL+"/api/health", nil)
	if err != nil {
		t.Fatal(err)
	}
	request.Host = "evil.example"
	blocked, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	blocked.Body.Close()
	if blocked.StatusCode != http.StatusForbidden {
		t.Fatalf("host guard: got %d, want 403", blocked.StatusCode)
	}
}
