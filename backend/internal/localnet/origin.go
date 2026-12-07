package localnet

import (
	"net"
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
	return loopbackHost(parsed.Hostname())
}

// AllowedHost rejects DNS-rebinding requests whose Host header is not local.
func AllowedHost(hostport string) bool {
	host := hostport
	if parsed, _, err := net.SplitHostPort(hostport); err == nil {
		host = parsed
	}
	return loopbackHost(host)
}

func loopbackHost(host string) bool {
	switch strings.ToLower(strings.Trim(host, "[]")) {
	case "localhost", "127.0.0.1", "::1":
		return true
	default:
		return false
	}
}
