@echo off
cd /d "%~dp0"

rem Lanza el servidor en segundo plano, sin ventana de consola
wscript "%~dp0run-hidden.vbs" "%~dp0"

rem Espera breve a que el servidor arranque
timeout /t 2 /nobreak >nul

rem Abre el dashboard en modo app (sin barra de direcciones ni pestanas)
set EDGE="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
if exist %EDGE% (
  start "" %EDGE% --app=http://localhost:5500/
) else (
  start "" "http://localhost:5500/"
)
