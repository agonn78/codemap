package webui

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestEmbeddedFrontendFallback(t *testing.T) {
	handler := Handler()
	server := httptest.NewServer(handler)
	defer server.Close()

	response, err := http.Get(server.URL + "/")
	if err != nil {
		t.Fatal(err)
	}
	body := make([]byte, 4096)
	n, _ := response.Body.Read(body)
	response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("index status: %d", response.StatusCode)
	}
	if !strings.Contains(string(body[:n]), "CodeMap") {
		t.Fatalf("unexpected index: %s", body[:n])
	}

	response, err = http.Get(server.URL + "/manifest.webmanifest")
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if got := response.Header.Get("Content-Type"); !strings.HasPrefix(got, "application/manifest+json") {
		t.Fatalf("manifest content type: %q", got)
	}

	response, err = http.Get(server.URL + "/projects/anything")
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("SPA fallback: %d", response.StatusCode)
	}

	request, _ := http.NewRequest(http.MethodPost, server.URL+"/", nil)
	response, err = http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != http.StatusMethodNotAllowed {
		t.Fatalf("post: %d", response.StatusCode)
	}
}
