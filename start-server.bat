@echo off
rem Serves this folder at http://localhost:8642 (this computer only). Close this window to stop.
cd /d "%~dp0"
set PORT=8642
where py >nul 2>nul
if not errorlevel 1 (
  start "" http://localhost:%PORT%/
  py -m http.server %PORT% --bind 127.0.0.1
  goto :eof
)
where python >nul 2>nul
if not errorlevel 1 (
  start "" http://localhost:%PORT%/
  python -m http.server %PORT% --bind 127.0.0.1
  goto :eof
)
echo Python was not found on this computer.
echo Install it from python.org, or run any static file server in this folder.
pause
