@echo off
title AetherDrop Server (Port 45678)
cd /d "%~dp0"
echo Starting AetherDrop on http://localhost:45678 ...
npm run start
pause
