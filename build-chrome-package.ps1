# Build a Chrome upload zip for the Chrome Web Store.
#
# Usage:
#   .\build-chrome-package.ps1

$ErrorActionPreference = "Stop"
$ExtensionDir = $PSScriptRoot
$DistDir = Join-Path $ExtensionDir "dist"
$ManifestPath = Join-Path $ExtensionDir "manifest.json"

if (-not (Test-Path $ManifestPath)) {
    Write-Host "ERROR: manifest.json not found." -ForegroundColor Red
    exit 1
}

if (-not (Test-Path $DistDir)) {
    New-Item -ItemType Directory -Path $DistDir | Out-Null
}

$manifest = Get-Content $ManifestPath | ConvertFrom-Json
$version = $manifest.version
$zipPath = Join-Path $DistDir "google-flights-hide-emissions-chrome-$version.zip"

if (Test-Path $zipPath) {
    Remove-Item $zipPath -Force
}

$stagingDir = Join-Path $DistDir "chrome-package"
if (Test-Path $stagingDir) {
    Remove-Item $stagingDir -Recurse -Force
}
New-Item -ItemType Directory -Path $stagingDir | Out-Null

Get-ChildItem -Path $ExtensionDir -Force | Where-Object {
    $_.Name -notin @("dist", "node_modules", "scripts", ".git", "amo-credentials.local", "amo-metadata.json", "package.json", "package-lock.json", "README.md", "AGENTS.md", "build-and-submit-listed.ps1", "build-chrome-package.ps1")
} | ForEach-Object {
    Copy-Item $_.FullName $stagingDir -Recurse -Force
}

Compress-Archive -Path (Join-Path $stagingDir "*") -DestinationPath $zipPath
Remove-Item $stagingDir -Recurse -Force

Write-Host "Chrome package created:" -ForegroundColor Green
Write-Host $zipPath -ForegroundColor White
