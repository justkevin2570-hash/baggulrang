@echo off
rem Installs the work timeline server on this PC (asks for admin rights). Safe to run again.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install.ps1"
