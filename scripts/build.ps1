# CodeMap portable build (Windows).
# Usage: pwsh -File scripts/build.ps1 [-Version vX.Y.Z] [-SkipFrontend] [-NoArchive]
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
        $Version = "dev"
    }
    if (-not $Version) { $Version = "dev" }
}
$Version = ($Version -replace '[^A-Za-z0-9._+-]', '-')
$commitRaw = git -C $root rev-parse HEAD 2>$null
if ($LASTEXITCODE -ne 0 -or -not $commitRaw) {
    $commit = "unknown"
} else {
    $commit = "$commitRaw".Trim()
}
$buildDate = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$arch = (& go env GOARCH).Trim()
if ($LASTEXITCODE -ne 0 -or -not $arch) { $arch = "amd64" }
Write-Host "CodeMap $Version ($arch, $commit)"

if (-not $SkipFrontend) {
    Push-Location (Join-Path $root "frontend")
    try {
        npm ci
        if ($LASTEXITCODE -ne 0) { throw "npm ci failed" }
        npm run build
        if ($LASTEXITCODE -ne 0) { throw "npm run build failed" }
    } finally {
        Pop-Location
    }
}

# Vite empties the output directory. Restore the tracked placeholder even with
# -SkipFrontend, so go build always finds at least one embedded file.
$webDist = Join-Path $root "backend/internal/webui/dist"
New-Item -ItemType Directory -Force -Path $webDist | Out-Null
$keep = Join-Path $webDist ".keep"
if (-not (Test-Path $keep)) { New-Item -ItemType File -Path $keep | Out-Null }
if (-not (Test-Path (Join-Path $webDist "index.html"))) {
    Write-Warning "Interface non compilée : le binaire renverra 503 pour l'interface (relancer sans -SkipFrontend)."
}

New-Item -ItemType Directory -Force -Path $dist | Out-Null
$binary = Join-Path $dist "codemap.exe"
Push-Location (Join-Path $root "backend")
$previousCgo = $env:CGO_ENABLED
$env:CGO_ENABLED = "0"
try {
    go build -trimpath -buildvcs=false `
        -ldflags "-s -w -X github.com/codemap-dev/codemap/backend/internal/config.Version=$Version -X github.com/codemap-dev/codemap/backend/internal/config.Commit=$commit -X github.com/codemap-dev/codemap/backend/internal/config.BuildDate=$buildDate" `
        -o $binary ./cmd/codemap
    if ($LASTEXITCODE -ne 0) { throw "go build failed" }
    if (-not $NoArchive) {
        $runtimeArgs = @()
        if ($env:CODEMAP_AI_RUNTIME_DIR) {
            $runtimeArgs = @("-runtime-dir", $env:CODEMAP_AI_RUNTIME_DIR)
        }
        go run ./cmd/releasepack -root .. -binary $binary -outdir ../dist `
            -os windows -arch $arch -version $Version -commit $commit -build-date $buildDate @runtimeArgs
        if ($LASTEXITCODE -ne 0) { throw "releasepack failed" }
    }
} finally {
    if ($null -eq $previousCgo) { Remove-Item Env:CGO_ENABLED -ErrorAction SilentlyContinue } else { $env:CGO_ENABLED = $previousCgo }
    Pop-Location
}

Write-Host "binary: $binary"