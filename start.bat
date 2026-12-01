@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 24 or newer: winget install OpenJS.NodeJS.LTS
  pause
  exit /b 1
)
node server.js %*
if errorlevel 1 (
  echo If port 8080 is busy, try: start.bat 8081
  pause
)
