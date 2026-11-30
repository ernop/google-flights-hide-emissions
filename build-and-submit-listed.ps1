# Firefox listed submission script for AMO
#
# Setup:
# 1. npm install -g web-ext
# 2. Create amo-credentials.local with:
#    AMO_JWT_ISSUER=...
#    AMO_JWT_SECRET=...
#
# Usage:
#   .\build-and-submit-listed.ps1
#   .\build-and-submit-listed.ps1 -BumpVersion patch

param(
    [ValidateSet("patch", "minor", "major", "")]
    [string]$BumpVersion = ""
)

$ErrorActionPreference = "Stop"
$ExtensionDir = $PSScriptRoot
$ManifestPath = Join-Path $ExtensionDir "manifest.json"
$MetadataPath = Join-Path $ExtensionDir "amo-metadata.json"
$CredentialsPath = Join-Path $ExtensionDir "amo-credentials.local"

function Get-ManifestVersion {
    $manifest = Get-Content $ManifestPath | ConvertFrom-Json
    return $manifest.version
}

function Set-ManifestVersion {
    param([string]$NewVersion)

    $content = Get-Content $ManifestPath -Raw
    $content = $content -replace '"version":\s*"[^"]+"', "`"version`": `"$NewVersion`""
    Set-Content -Path $ManifestPath -Value $content -NoNewline
}

function Bump-Version {
    param([string]$Type)

    $current = Get-ManifestVersion
    $parts = $current.Split(".")
    while ($parts.Count -lt 3) { $parts += "0" }

    switch ($Type) {
        "major" { $parts[0] = [int]$parts[0] + 1; $parts[1] = "0"; $parts[2] = "0" }
        "minor" { $parts[1] = [int]$parts[1] + 1; $parts[2] = "0" }
        "patch" { $parts[2] = [int]$parts[2] + 1 }
    }

    $newVersion = $parts -join "."
    Set-ManifestVersion $newVersion
    Write-Host "Version bumped: $current -> $newVersion" -ForegroundColor Green
    return $newVersion
}

function Get-AmoCredentials {
    if (-not (Test-Path $CredentialsPath)) {
        Write-Host "`nERROR: amo-credentials.local not found!" -ForegroundColor Red
        Write-Host "Create it in this folder with AMO_JWT_ISSUER and AMO_JWT_SECRET." -ForegroundColor Yellow
        exit 1
    }

    $apiKey = $null
    $apiSecret = $null

    Get-Content $CredentialsPath | ForEach-Object {
        if ($_ -match "^AMO_JWT_ISSUER=(.+)$") { $apiKey = $matches[1] }
        if ($_ -match "^AMO_JWT_SECRET=(.+)$") { $apiSecret = $matches[1] }
    }

    if (-not $apiKey -or -not $apiSecret) {
        Write-Host "`nERROR: amo-credentials.local is missing AMO_JWT_ISSUER or AMO_JWT_SECRET" -ForegroundColor Red
        exit 1
    }

    return @{
        ApiKey = $apiKey
        ApiSecret = $apiSecret
    }
}

if ($BumpVersion) {
    $version = Bump-Version -Type $BumpVersion
} else {
    $version = Get-ManifestVersion
}

if (-not (Test-Path $MetadataPath)) {
    Write-Host "`nERROR: amo-metadata.json not found!" -ForegroundColor Red
    exit 1
}

if (-not (Get-Command "web-ext" -ErrorAction SilentlyContinue)) {
    Write-Host "`nERROR: web-ext not found!" -ForegroundColor Red
    Write-Host "Install it with: npm install -g web-ext" -ForegroundColor Yellow
    exit 1
}

$credentials = Get-AmoCredentials

Write-Host "`nSubmitting listed Firefox extension v$version..." -ForegroundColor Cyan
Push-Location $ExtensionDir
try {
    web-ext sign `
        --channel=listed `
        --amo-metadata="$MetadataPath" `
        --api-key="$($credentials.ApiKey)" `
        --api-secret="$($credentials.ApiSecret)" `
        --ignore-files="amo-credentials.local" `
        --ignore-files="amo-metadata.json" `
        --ignore-files="dist" `
        --ignore-files="node_modules" `
        --ignore-files="scripts" `
        --ignore-files="package.json" `
        --ignore-files="package-lock.json" `
        --ignore-files="*.md" `
        --ignore-files="*.ps1"

    if ($LASTEXITCODE -ne 0) {
        Write-Host "`nListed submission failed." -ForegroundColor Red
        exit 1
    }
} finally {
    Pop-Location
}

Write-Host "`n========================================" -ForegroundColor Green
Write-Host "SUBMISSION SENT" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
Write-Host "Version: $version" -ForegroundColor White
Write-Host "Check your AMO developer dashboard for review status and listing fields." -ForegroundColor Yellow
