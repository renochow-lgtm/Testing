@echo off
rem Double-click to start the artwork checker. The first run installs what it needs.
cd /d "%~dp0"
set "PY=py -3"
%PY% --version >nul 2>&1 || set "PY=python"
%PY% --version >nul 2>&1 || (
  echo Python is not installed on this computer.
  echo Install Python 3.10 or newer from python.org or the company software portal, then run this again.
  pause
  exit /b 1
)
if not exist ".venv\Scripts\python.exe" (
  echo First run: setting up. This takes a minute or two and needs internet access once.
  %PY% -m venv .venv || goto :failed
  ".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -r requirements.txt || goto :failed
)
".venv\Scripts\python.exe" web_app.py
pause
exit /b 0

:failed
echo.
echo Setup did not finish. Check the internet connection and run this again.
if exist ".venv" rmdir /s /q ".venv"
pause
exit /b 1
