# GameAsset Hub one-click launcher (t8).
# Flow: locate Node -> bootstrap pnpm via tools/pnpm.cjs -> install deps if missing
#       -> build web/dist if missing -> start server in background (tsx, no compile)
#       -> poll /api/v1/health -> open default browser.
$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot -Parent
Set-Location $Root

function Write-Step([string]$msg) { Write-Host "[hub] $msg" -ForegroundColor Cyan }

# 1) Locate node: PATH first, fallback to known standalone binaries.
$Node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $Node) {
  foreach ($cand in @("$env:USERPROFILE\.pi\bin\node.exe", 'C:\Program Files\nodejs\node.exe')) {
    if (Test-Path $cand) { $Node = $cand; break }
  }
}
if (-not $Node) { throw 'Node.js not found (v20+ required).' }
Write-Step "Node: $Node"

# 2) pnpm bootstrap: repo-local tools/pnpm.cjs run by node, no global npm/pnpm needed.
if (-not (Test-Path 'tools\pnpm.cjs')) {
  Write-Step 'Downloading pnpm bootstrapper tools\pnpm.cjs'
  New-Item -ItemType Directory -Force -Path tools | Out-Null
  Invoke-WebRequest 'https://get.pnpm.io/v6.js' -OutFile 'tools\pnpm.cjs'
}
function Hub-Pnpm([string[]]$pnpmArgs) { & $Node 'tools\pnpm.cjs' @pnpmArgs }

# 3) Install dependencies (root + web workspace).
if (-not (Test-Path 'node_modules')) { Write-Step 'Installing root dependencies'; Hub-Pnpm @('install') }
if (-not (Test-Path 'web\node_modules')) { Write-Step 'Installing web dependencies'; Hub-Pnpm @('--filter', '@gameasset-hub/web', 'install') }

# 4) Build frontend when dist is missing.
if (-not (Test-Path 'web\dist\index.html')) {
  Write-Step 'Building web/dist'
  Hub-Pnpm @('--filter', '@gameasset-hub/web', 'build')
}

# 5) Start server in background; logs to data/logs/server.out.log(.err).
$logDir = Join-Path $Root 'data\logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$outLog = Join-Path $logDir 'server.out.log'
Write-Step 'Starting server'
$proc = Start-Process -FilePath $Node -ArgumentList '--import', 'tsx', 'server/src/index.ts' `
  -WorkingDirectory $Root -WindowStyle Hidden -RedirectStandardOutput $outLog -RedirectStandardError "$outLog.err" -PassThru
$proc.Id | Set-Content (Join-Path $Root 'data\server.pid')

# 6) Wait for health check, then open browser.
$port = 3210
$cfg = Join-Path $Root 'data\config.json'
if (Test-Path $cfg) {
  $m = [regex]::Match((Get-Content $cfg -Raw), '"port"\s*:\s*(\d+)')
  if ($m.Success) { $port = [int]$m.Groups[1].Value }
}
$url = "http://127.0.0.1:$port/"
$ok = $false
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Milliseconds 700
  try {
    $r = Invoke-WebRequest "http://127.0.0.1:$port/api/v1/health" -UseBasicParsing -TimeoutSec 2
    if ($r.StatusCode -eq 200) { $ok = $true; break }
  } catch { }
}
if (-not $ok) { Write-Warning "Health check failed; see $outLog" }
else { Write-Step "Ready at $url"; & cmd.exe /c start "" $url }
Write-Step "PID $($proc.Id). Stop with scripts\stop.ps1"
exit 0
