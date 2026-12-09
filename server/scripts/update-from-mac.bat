@echo off
setlocal
rem Run once on the PC after the Mac sent a new auto-update.ps1 (Downloads). Takes the NEWEST auto-update*.ps1 in
rem Downloads (Taildrop names a second copy "auto-update (1).ps1"), copies it into todo-server\scripts, sets the
rem older copies aside, and reinstalls "Tasks auto-update" (asks for administrator rights). Afterwards the app
rem versions sent by the Mac are deployed by themselves: app-now*.zip at once, app-next*.zip from 05:00.
set "SRV=%USERPROFILE%\Documents\todo-server"
set "DL=%USERPROFILE%\Downloads"
if not exist "%SRV%\scripts\auto-update.ps1" ( echo todo-server not found in %SRV% & pause & exit /b 1 )
set "NEW="
for /f "delims=" %%F in ('dir /b /a-d /o-d "%DL%\auto-update*.ps1" 2^>nul') do if not defined NEW set "NEW=%%F"
if defined NEW (
  copy /y "%SRV%\scripts\auto-update.ps1" "%SRV%\scripts\auto-update.ps1.before-mac-pickup" >nul
  copy /y "%DL%\%NEW%" "%SRV%\scripts\auto-update.ps1" >nul
  if not exist "%SRV%\setup-history" mkdir "%SRV%\setup-history"
  for /f "delims=" %%F in ('dir /b /a-d "%DL%\auto-update*.ps1" 2^>nul') do move /y "%DL%\%%F" "%SRV%\setup-history\%%F" >nul
  echo auto-update.ps1 updated from "%NEW%".
) else (
  echo No auto-update*.ps1 in Downloads: keeping the current one.
)
call "%SRV%\scripts\install-auto-update.bat"
