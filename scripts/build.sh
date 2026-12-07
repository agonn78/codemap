#!/usr/bin/env bash
# CodeMap portable build (Linux/macOS).
# Usage: ./scripts/build.sh [version]
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
version="${1:-}"
if [ -z "$version" ]; then
  version="$(git -C "$root" describe --tags --always --dirty 2>/dev/null || echo 0.2.0)"
fi
# Keep archive/stage names filesystem-safe (tags or branch names may contain /).
version="$(printf '%s' "$version" | tr -c 'A-Za-z0-9._-' '-')"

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

echo "CodeMap $version ($os/$arch)"
(cd "$root/frontend" && npm ci)
(cd "$root/frontend" && npm run build)
mkdir -p "$root/backend/internal/webui/dist"
touch "$root/backend/internal/webui/dist/.keep"
if [ ! -f "$root/backend/internal/webui/dist/index.html" ]; then
  echo "warning: interface non compilée (dist/index.html absent): l'UI répondra 503" >&2
fi

mkdir -p "$root/dist"
(cd "$root/backend" && go build -trimpath \
  -ldflags "-s -w -X github.com/codemap-dev/codemap/backend/internal/config.Version=$version" \
  -o "$root/dist/codemap" ./cmd/codemap)

stage="$root/dist/codemap-$version-$os-$arch"
rm -rf "$stage"
mkdir -p "$stage/docs"
cp "$root/dist/codemap" "$stage/"
cp "$root/README.md" "$root/LICENSE" "$root/docs/THIRD_PARTY_NOTICES.md" "$stage/"
cp "$root/docs/BUILD.md" "$stage/docs/"
(cd "$root/dist" && tar -czf "codemap-$version-$os-$arch.tar.gz" "codemap-$version-$os-$arch")
echo "archive: $root/dist/codemap-$version-$os-$arch.tar.gz"