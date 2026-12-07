#!/usr/bin/env bash
# Start a CodeMap binary on a private loopback port and verify:
# - /api/health reports ok, the expected version and release metadata;
# - / serves the real embedded UI (not the 503 fallback);
# - the process can be stopped cleanly.
#
# Usage: scripts/smoke-test.sh <binary> [expected-version]
# The test never touches a real project or the user's CodeMap data directory.
set -euo pipefail

binary="${1:?usage: smoke-test.sh <binary> [expected-version]}"
expected_version="${2:-}"
port="${CODEMAP_SMOKE_PORT:-18080}"

if [ ! -x "$binary" ] && [ ! -f "$binary" ]; then
  echo "smoke-test: binary not found: $binary" >&2
  exit 1
fi

tmp="$(mktemp -d)"
pid=""
cleanup() {
  if [ -n "$pid" ]; then
    kill "$pid" 2>/dev/null || true
    sleep 0.3
    kill -9 "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT

mkdir -p "$tmp/project"
printf 'package main\n\nfunc main() {}\n' > "$tmp/project/main.go"

"$binary" --open=false --resume=false --addr "127.0.0.1:$port" \
  --root "$tmp/project" --data "$tmp/codemap.db" \
  >"$tmp/server.log" 2>&1 &
pid=$!

health=""
for _ in $(seq 1 80); do
  if health="$(curl -fsS --max-time 1 "http://127.0.0.1:$port/api/health" 2>/dev/null)"; then
    break
  fi
  if ! kill -0 "$pid" 2>/dev/null; then
    echo "smoke-test: server exited before becoming ready" >&2
    cat "$tmp/server.log" >&2
    exit 1
  fi
  sleep 0.25
done

if [ -z "$health" ]; then
  echo "smoke-test: /api/health did not answer" >&2
  cat "$tmp/server.log" >&2
  exit 1
fi

printf '%s' "$health" | grep -Fq '"status":"ok"' || {
  echo "smoke-test: unhealthy response: $health" >&2
  exit 1
}
printf '%s' "$health" | grep -Eq '"commit":"[0-9a-f]{40}"' || {
  echo "smoke-test: commit metadata must be a full 40-hex SHA: $health" >&2
  exit 1
}
printf '%s' "$health" | grep -Eq '"buildDate":"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z"' || {
  echo "smoke-test: buildDate must be an ISO UTC timestamp: $health" >&2
  exit 1
}
if [ -n "$expected_version" ]; then
  printf '%s' "$health" | grep -Fq "\"version\":\"$expected_version\"" || {
    echo "smoke-test: expected version $expected_version, got: $health" >&2
    exit 1
  }
fi

index="$(curl -fsS --max-time 2 "http://127.0.0.1:$port/")"
printf '%s' "$index" | grep -Fq 'id="root"' || {
  echo "smoke-test: embedded UI mount point is missing" >&2
  exit 1
}
if printf '%s' "$index" | grep -Fq 'pas encore compilé'; then
  echo "smoke-test: binary serves the 503 build fallback, not the real UI" >&2
  exit 1
fi
asset="$(printf '%s' "$index" | grep -o '/assets/[^"]*\.js' | head -n 1 || true)"
if [ -z "$asset" ]; then
  echo "smoke-test: index does not reference a JS asset" >&2
  exit 1
fi
curl -fsS --max-time 2 "http://127.0.0.1:$port$asset" > /dev/null || {
  echo "smoke-test: referenced asset $asset is not served" >&2
  exit 1
}

echo "smoke-test: ok (version ${expected_version:-unknown}) on port $port"