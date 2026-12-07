@echo off
rem Tu xin quyen Administrator roi chay cai-dat.ps1
net session >nul 2>&1 || (powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs" & exit /b)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0cai-dat.ps1"
pause
