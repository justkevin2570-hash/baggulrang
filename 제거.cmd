@echo off
rem Removes Baggulrang from this PC (asks for admin rights). Asks before deleting the data folder.
rem The progress window shows the steps; this black window starts minimized and closes at once.
start "" /min powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\uninstall.ps1"
