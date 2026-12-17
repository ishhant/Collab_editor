@echo off
start "CoSync Backend" cmd /k "cd /d "%~dp0server" && npm run dev"
start "CoSync Frontend" cmd /k "cd /d "%~dp0client" && npm run dev"
