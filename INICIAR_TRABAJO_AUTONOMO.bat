@echo off
setlocal
cd /d "%~dp0"
echo [1/2] Ejecutando OpenCode (modo run)...
where opencode >nul 2>nul
if %errorlevel%==0 (
  opencode run "Lee TODO.md y ejecuta las tareas pendientes de este proyecto de forma autonoma. No pidas confirmaciones. Verifica build/typecheck/lint y deja TODO.md actualizado."
) else (
  echo OpenCode CLI no encontrado en PATH.
)
echo [2/2] Ejecutando auto-resolve-loop...
node scripts\auto-resolve-loop.mjs
