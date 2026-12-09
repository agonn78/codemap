#!/usr/bin/env bash
# CodeMap portable build (Linux/macOS).
# Usage: ./scripts/build.sh [version]
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
version="${1:-}"
if [ -z "$version" ]; then
  version="$(git -C "$root" describe --tags --always --dirty 2>/dev/null || echo dev)"
fi
# Keep metadata filesystem-safe (tags or branch names may contain /).
version="$(printf '%s' "$version" | tr -c 'A-Za-z0-9._+-' '-')"
commit="$(git -C "$root" rev-parse HEAD 2>/dev/null || echo unknown)"
build_date="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

os="$(uname -s | tr '[:upper:]' '[:lower:]')"
case "$os" in
  darwin) os="darwin" ;;
  linux) os="linux" ;;
  *) echo "unsupported OS: $os" >&2; exit 1 ;;
esac
arch="$(uname -m)"
case "$arch" in
  x86_64|amd64) arch="amd64" ;;
  aarch64|arm64) arch="arm64" ;;
  *) echo "unsupported architecture: $arch" >&2; exit 1 ;;
esac

echo "CodeMap $version ($os/$arch, $commit)"
(cd "$root/frontend" && npm ci)
(cd "$root/frontend" && npm run build)
mkdir -p "$root/backend/internal/webui/dist"
touch "$root/backend/internal/webui/dist/.keep"
if [ ! -f "$root/backend/internal/webui/dist/index.html" ]; then
  echo "warning: interface non compilée (dist/index.html absent): l'UI répondra 503" >&2
fi

mkdir -p "$root/dist"
(cd "$root/backend" && CGO_ENABLED=0 go build -trimpath -buildvcs=false \
  -ldflags "-s -w -X github.com/codemap-dev/codemap/backend/internal/config.Version=$version -X github.com/codemap-dev/codemap/backend/internal/config.Commit=$commit -X github.com/codemap-dev/codemap/backend/internal/config.BuildDate=$build_date" \
  -o "$root/dist/codemap" ./cmd/codemap)
pack_args=(
  -root .. -binary "$root/dist/codemap" -outdir "$root/dist"
  -os "$os" -arch "$arch" -version "$version" -commit "$commit" -build-date "$build_date"
)
if [ -n "${CODEMAP_AI_RUNTIME_DIR:-}" ]; then
  pack_args+=(-runtime-dir "$CODEMAP_AI_RUNTIME_DIR")
fi
(cd "$root/backend" && go run ./cmd/releasepack "${pack_args[@]}")