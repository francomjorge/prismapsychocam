@echo off
cd /d "%~dp0"
where py >nul 2>&1
if %errorlevel%==0 (
  start "" "http://localhost:8765/gpu01.html"
  py -3 -m http.server 8765 --bind 127.0.0.1
) else (
  where python >nul 2>&1
  if errorlevel 1 (
    echo Instalar Python 3 o servir esta carpeta con otro servidor HTTP local.
    pause
    exit /b 1
  )
  start "" "http://localhost:8765/gpu01.html"
  python -m http.server 8765 --bind 127.0.0.1
)
pause
