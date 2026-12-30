@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto nonode
if not exist node_modules call npm install
if errorlevel 1 goto end
start "" /min cmd /c "timeout /t 3 >nul & start http://localhost:3000"
call npm start
goto end
:nonode
echo Node.js 22.13 or later is required. Install it from https://nodejs.org and run this file again.
:end
pause
