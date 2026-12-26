# GameAsset Hub stop script: kill the server started by start.ps1 via data/server.pid.
$ErrorActionPreference = 'SilentlyContinue'
$Root = Split-Path $PSScriptRoot -Parent
$pidFile = Join-Path $Root 'data\server.pid'
if (Test-Path $pidFile) {
  $p = Get-Content $pidFile
  if ($p) {
    Stop-Process -Id ([int]$p) -Force -ErrorAction SilentlyContinue
    Write-Host "[hub] stopped PID $p"
    Remove-Item $pidFile -Force
  }
} else {
  Write-Host '[hub] no pid file; find it by port: Get-NetTCPConnection -LocalPort 3210 | Select-Object OwningProcess'
}