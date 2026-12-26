@echo off
rem GameAsset Hub one-click launcher. Double-click: detect env -> install deps -> build web -> start server -> open browser.
setlocal
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1"
endlocal