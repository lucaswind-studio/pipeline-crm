@echo off
title Pipeline
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)
node scripts\prepare.mjs
if errorlevel 1 goto fail
set PIPELINE_OPEN_BROWSER=1
call npm start
if errorlevel 1 goto fail
exit /b 0
:fail
echo.
echo Pipeline could not start. Read the message above.
pause
exit /b 1
