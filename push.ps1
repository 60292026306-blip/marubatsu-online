# 使い方: powershell -ExecutionPolicy Bypass -File push.ps1 -RepoUrl "https://github.com/USERNAME/REPO.git"
param(
  [Parameter(Mandatory=$true)] [string]$RepoUrl,
  [string]$User = ""
)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
if (-not (Test-Path .git)) {
  git init | Out-Null
  git checkout -b main 2>$null | Out-Null
}
git config user.email "6029_2026_306@g.miyazaki-c.ed.jp"
git config user.name  "imadanao"
git add .
$status = git status --porcelain
if ($status) { git commit -m "update" | Out-Null }
$existing = git remote get-url origin 2>$null
if (-not $existing) { git remote add origin $RepoUrl }
git push -u origin main
Write-Host "PUSH_DONE"
