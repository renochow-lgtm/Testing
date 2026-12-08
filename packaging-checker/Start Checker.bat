@echo off
rem Double-click to start the artwork checker. The first run installs what it needs.
cd /d "%~dp0"
call :setup || exit /b 1
".venv\Scripts\python.exe" web_app.py
pause
exit /b 0

:setup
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
)
rem Install again whenever the list of required packages has changed, for example after an update.
fc /b requirements.txt ".venv\requirements.installed" >nul 2>&1 && exit /b 0
echo Installing what the checker needs...
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -r requirements.txt || goto :failed
copy /y requirements.txt ".venv\requirements.installed" >nul
exit /b 0

:failed
echo.
echo Setup did not finish. Check the internet connection and run this again.
echo If it keeps failing, delete the .venv folder next to this file and try once more.
pause
exit /b 1
