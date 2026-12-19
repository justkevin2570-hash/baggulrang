@echo off
rem One-click install for the school PC (asks for admin rights). Safe to run again.
rem The progress window shows the steps; this black window starts minimized and closes at once.
start "" /min powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install.ps1"
