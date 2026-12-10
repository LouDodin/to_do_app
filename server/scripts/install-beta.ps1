# Adds the beta for the admins to the app server (10 Dec 2026). Run through install-orga-beta.bat.
# Replaces tools\serve_app.py, tools\healthcheck.py and scripts\auto-update.ps1, and adds tools\beta.py,
# from the folder beta-setup. Each file is replaced only if it is the version expected (beta-setup\expected.txt):
# a file changed on the PC since is never overwritten. If the app does not answer afterwards, everything is put back.
param([switch]$NoPause)
. "$PSScriptRoot\_common.ps1"
Assert-Admin $PSCommandPath $(if ($NoPause) { '-NoPause' })
Start-Log 'install-beta'
$src = Join-Path $Root 'beta-setup'

function Get-TextHash([string]$Path) {
  $t = [IO.File]::ReadAllText($Path, [Text.Encoding]::UTF8).TrimStart([char]0xFEFF) -replace "`r`n", "`n"
  $sha = [Security.Cryptography.SHA256]::Create()
  return -join ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($t)) | ForEach-Object { $_.ToString('x2') })
}
function Restart-App {
  Stop-ScheduledTask -TaskName 'Tasks app' -ErrorAction SilentlyContinue
  Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object { $_.CommandLine -like '*serve_app.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep 1
  Start-ScheduledTask -TaskName 'Tasks app'
}
# The new app server answers 401 ("sign in first") to /beta; the old one answers it with the app's page.
function Test-Beta {
  try { Invoke-WebRequest 'http://127.0.0.1:5173/beta' -UseBasicParsing -TimeoutSec 10 | Out-Null; return $false }
  catch { return ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) }
}

Step 'Checking the files on this PC'
$items = @(); $bad = $false
foreach ($line in Get-Content (Join-Path $src 'expected.txt')) {
  $rel, $oldHash = $line.Trim() -split '\|'
  if (-not $rel) { continue }
  $new = Join-Path $src (Split-Path $rel -Leaf)
  $cur = Join-Path $Root $rel
  if (-not (Test-Path $new)) { Fail "$rel is missing from beta-setup"; $bad = $true; continue }
  $newHash = Get-TextHash $new
  if ($oldHash -eq 'new') {
    if ((Test-Path $cur) -and (Get-TextHash $cur) -ne $newHash) { Warn "${rel}: another version is there, kept as a backup" }
  } elseif (-not (Test-Path $cur)) { Fail "$rel is not on this PC"; $bad = $true; continue }
  else {
    $h = Get-TextHash $cur
    if ($h -ne $oldHash -and $h -ne $newHash) { Fail "$rel was changed on this PC since: not replaced"; $bad = $true; continue }
  }
  Ok $rel
  $items += [pscustomobject]@{ New = $new; Cur = $cur; Rel = $rel }
}
if ($bad) { Fail 'Nothing was changed. Tell Claude what is written above.'; Stop-Log -NoPause:$NoPause; exit 1 }

Step 'Installing'
$backup = Join-Path $Root ('setup-history\before-beta-{0}' -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Force -Path $backup | Out-Null
foreach ($i in $items) {
  $i | Add-Member Backup (Join-Path $backup (Split-Path $i.Rel -Leaf))
  if (Test-Path $i.Cur) { Copy-Item $i.Cur $i.Backup -Force }
}
$ok = $true
try { foreach ($i in $items) { Copy-Item $i.New $i.Cur -Force -ErrorAction Stop } } catch { Fail "copy: $_"; $ok = $false }
$admins = Join-Path $State 'beta-admins.txt'
if (-not (Test-Path $admins)) { Set-Content -Path $admins -Encoding ASCII -Value '# Usernames, one per line, that can use and publish the beta. The main account always can.' }
Restart-App
if ($ok) { $ok = (Test-Url 'http://127.0.0.1:5173/') -and (Test-Beta) }
if ($ok) { Ok 'the beta is ready: an admin sees it in Orga, under Help (?) > Status' }
else {
  Fail 'the app server does not answer as it should: putting the files back'
  foreach ($i in $items) {
    if (Test-Path $i.Backup) { Copy-Item $i.Backup $i.Cur -Force } else { Remove-Item $i.Cur -Force -ErrorAction SilentlyContinue }
  }
  Restart-App
  if (Test-Url 'http://127.0.0.1:5173/') { Ok 'everything is as before' } else { Fail 'still not answering: run restart-server.bat' }
}
Stop-Log -NoPause:$NoPause
