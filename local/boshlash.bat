@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  powershell -NoProfile -ExecutionPolicy Bypass -File setup.ps1
  if errorlevel 1 goto end
)
".venv\Scripts\python.exe" avatar_server.py
:end
pause
