# DBA Coworker v17 — Quick Start
# YSecIT Software | PouraDBA

Write-Host ""
Write-Host "  ____  ____    _      ____                     _             " -ForegroundColor DarkYellow
Write-Host " |  _ \| __ )  / \    / ___|___  ___ ___  _ __ | | _____ _ __ " -ForegroundColor DarkYellow
Write-Host " | | | |  _ \ / _ \  | |   / _ \/ __/ _ \| '_ \| |/ / _ \ '__|" -ForegroundColor DarkYellow
Write-Host " | |_| | |_) / ___ \ | |__| (_) \__ \ (_) | |_) |   <  __/ |   " -ForegroundColor DarkYellow
Write-Host " |____/|____/_/   \_\ \____\___/|___/\___/| .__/|_|\_\___|_|   " -ForegroundColor DarkYellow
Write-Host "                                          |_| v17              " -ForegroundColor DarkYellow
Write-Host ""
Write-Host "  YSecIT Software India Pvt. Ltd. | PouraDBA" -ForegroundColor Gray
Write-Host ""

# Check Node.js
$nodeVersion = & node --version 2>$null
if (-not $nodeVersion) {
    Write-Host "  [ERROR] Node.js not found. Install from https://nodejs.org" -ForegroundColor Red
    exit 1
}
Write-Host "  [OK] Node.js $nodeVersion" -ForegroundColor Green

# Install backend dependencies
Write-Host ""
Write-Host "  Installing backend dependencies..." -ForegroundColor Yellow
Set-Location backend
npm install --silent
Set-Location ..

# Install frontend dependencies & build
Write-Host "  Installing frontend dependencies..." -ForegroundColor Yellow
Set-Location frontend
npm install --silent

Write-Host "  Building frontend..." -ForegroundColor Yellow
npm run build 2>$null
Set-Location ..

# Start server
Write-Host ""
Write-Host "  Starting DBA Coworker v17..." -ForegroundColor Green
Write-Host ""
Write-Host "  URL:  http://localhost:4000" -ForegroundColor Cyan
Write-Host "  Stop: Ctrl+C" -ForegroundColor Gray
Write-Host ""

Set-Location backend
node server.js
