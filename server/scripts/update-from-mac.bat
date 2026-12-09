@echo off
rem Run once on the PC after the Mac sent a new auto-update.ps1 (Downloads). Copies it into todo-server\scripts
rem and reinstalls "Tasks auto-update" (asks for administrator rights). Afterwards, new app versions sent by the
rem Mac at night are deployed by themselves from 05:00.
set "SRV=%USERPROFILE%\Documents\todo-server"
if not exist "%SRV%\scripts\auto-update.ps1" ( echo todo-server not found in %SRV% & pause & exit /b 1 )
if exist "%USERPROFILE%\Downloads\auto-update.ps1" (
  copy /y "%SRV%\scripts\auto-update.ps1" "%SRV%\scripts\auto-update.ps1.before-mac-pickup" >nul
  move /y "%USERPROFILE%\Downloads\auto-update.ps1" "%SRV%\scripts\auto-update.ps1" >nul
  echo auto-update.ps1 updated.
)
call "%SRV%\scripts\install-auto-update.bat"
