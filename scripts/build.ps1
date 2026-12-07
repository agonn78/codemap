# CodeMap portable build (Windows).
# Usage: pwsh -File scripts/build.ps1 [-Version 0.2.0] [-SkipFrontend] [-NoArchive]
param(
    [string]$Version = "",
    [switch]$SkipFrontend,
    [switch]$NoArchive
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root "dist"

if (-not $Version) {
    try {
        $Version = (git -C $root describe --tags --always --dirty 2>$null).Trim()
    } catch {
        $Version = "0.2.0"
    }
    if (-not $Version) { $Version = "0.2.0" }
}
Write-Host "CodeMap $Version"

if (-not $SkipFrontend) {
    Push-Location (Join-Path $root "frontend")
    try {
        if (-not (Test-Path "node_modules")) { npm ci } else { npm install --no-audit --no-fund }
        npm run build
    } finally {
        Pop-Location
    }
    # Vite empties the output directory; keep the tracked placeholder.
    $keep = Join-Path $root "backend/internal/webui/dist/.keep"
    if (-not (Test-Path $keep)) { New-Item -ItemType File -Path $keep | Out-Null }
}

New-Item -ItemType Directory -Force -Path $dist | Out-Null
$binary = Join-Path $dist "codemap.exe"
Push-Location (Join-Path $root "backend")
try {
    go build -trimpath -ldflags "-s -w -X github.com/codemap-dev/codemap/backend/internal/config.Version=$Version" -o $binary ./cmd/codemap
    if ($LASTEXITCODE -ne 0) { throw "go build failed" }
} finally {
    Pop-Location
}

if (-not $NoArchive) {
    $stage = Join-Path $dist "codemap-$Version-windows-amd64"
    if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
    New-Item -ItemType Directory -Force -Path $stage | Out-Null
    Copy-Item $binary (Join-Path $stage "codemap.exe")
    Copy-Item (Join-Path $root "README.md") $stage
    Copy-Item (Join-Path $root "LICENSE") $stage
    Copy-Item (Join-Path $root "docs/THIRD_PARTY_NOTICES.md") $stage
    New-Item -ItemType Directory -Force -Path (Join-Path $stage "docs") | Out-Null
    Copy-Item (Join-Path $root "docs/BUILD.md") (Join-Path $stage "docs")
    $zip = Join-Path $dist "codemap-$Version-windows-amd64.zip"
    if (Test-Path $zip) { Remove-Item $zip }
    Compress-Archive -Path (Join-Path $stage "*") -DestinationPath $zip
    Write-Host "archive: $zip"
}

Write-Host "binary: $binary"