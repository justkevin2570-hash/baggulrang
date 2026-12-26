@echo off
chcp 65001 >nul
if not exist "%~dp0install.ps1" (
  echo 압축을 먼저 푼 뒤 install.cmd 를 실행해 주세요.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
