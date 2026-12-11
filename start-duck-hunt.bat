@echo off
title Start Project
cd /d "%~dp0"

echo Starting the project...
start "npm start" cmd /k "cd /d ""%~dp0"" && npm start"

echo Waiting for the server to start...
timeout /t 5 /nobreak >nul

start "" "http://localhost:3000"
