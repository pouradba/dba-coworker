@echo off
title DBA Coworker v17 - YSecIT
echo.
echo   DBA Coworker v17 - YSecIT Software
echo   ===================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo   [ERROR] Node.js not found. Install from https://nodejs.org
    pause
    exit /b 1
)

echo   [OK] Node.js found
echo   Starting server...
echo.
echo   URL:  http://localhost:4000
echo   Stop: Ctrl+C
echo.

cd /d "%~dp0backend"
node server.js
pause
