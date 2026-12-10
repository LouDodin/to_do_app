@echo off
setlocal
rem Run once on the PC (10 Dec 2026): installs the beta for the admins, from Downloads\orga-beta-setup.zip.
set "SRV=%USERPROFILE%\Documents\todo-server"
set "ZIP=%USERPROFILE%\Downloads\orga-beta-setup.zip"
if not exist "%SRV%\scripts\_common.ps1" ( echo todo-server not found in %SRV% & pause & exit /b 1 )
if not exist "%ZIP%" ( echo %ZIP% not found & pause & exit /b 1 )
if exist "%SRV%\beta-setup" rmdir /s /q "%SRV%\beta-setup"
powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -LiteralPath '%ZIP%' -DestinationPath '%SRV%\beta-setup' -Force"
if not exist "%SRV%\beta-setup\install-beta.ps1" ( echo The zip could not be opened. & pause & exit /b 1 )
copy /y "%SRV%\beta-setup\install-beta.ps1" "%SRV%\scripts\install-beta.ps1" >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%SRV%\scripts\install-beta.ps1"
