@echo off
rem Removes the work timeline from this PC (asks for admin rights). Asks before deleting the data folder.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\uninstall.ps1"
