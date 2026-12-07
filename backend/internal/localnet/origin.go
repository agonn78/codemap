package localnet

import (
	"net/url"
	"strings"
)

// AllowedOrigin accepts same-origin/empty origins and loopback development
// origins, which is all a local desktop application needs.
func AllowedOrigin(origin string) bool {
	origin = strings.TrimSpace(origin)
	if origin == "" {
		return true
	}
	parsed, err := url.Parse(origin)
	if err != nil {
		return false
	}
	switch strings.ToLower(parsed.Hostname()) {
	case "localhost", "127.0.0.1", "::1":
		return true
	default:
		return false
	}
}
