@echo off
rem Only checks whether this PC can run the app. Installs nothing.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install.ps1" -CheckOnly
