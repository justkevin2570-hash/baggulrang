@echo off
rem One-click install for the school PC (asks for admin rights). Safe to run again.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install.ps1"
