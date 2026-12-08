@echo off
rem Double-click to confirm the checker works on this computer. Uses a made-up artwork.
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo Run "Start Checker.bat" once first, then run this again.
  pause
  exit /b 1
)
".venv\Scripts\python.exe" selftest.py
pause
