@echo off
rem Start Runway: installs dependencies on first run, then opens the game in your browser.
rem Close this window (or press Ctrl+C) to stop the game.
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get it from https://nodejs.org and run this again.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Installing dependencies, this takes a minute the first time...
  call npm.cmd install
  if errorlevel 1 (
    echo npm install failed.
    pause
    exit /b 1
  )
)

echo Starting Runway. Your browser will open shortly.
call npm.cmd run dev -- --open
pause
