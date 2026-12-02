# UNTESTED: this script has never been run on Windows. Expect to fix it. See kiosk\UNTESTED-WINDOWS.md.
# Windows PowerShell 5.1 turns ANY text a native program writes to stderr into a terminating error when $ErrorActionPreference is 'Stop'
# (npm and node-gyp write progress to stderr). So native commands run with 'Continue' and are judged by their exit code only.
# First run of the MEASUR kiosk on Windows 10/11. Run from the kiosk folder in a normal (non-administrator) PowerShell:
#   powershell -ExecutionPolicy Bypass -File scripts\windows-first-run.ps1
# Steps: check tools -> npm ci -> build native addon -> verify addon -> start dev server -> launch kiosk.
# Every step stops on failure and tells you what to send back. Nothing here changes system settings.
$ErrorActionPreference = 'Stop'
function Native([scriptblock]$cmd) { $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'; try { & $cmd } finally { $ErrorActionPreference = $old } }
Set-Location (Split-Path -Parent $PSScriptRoot)
$kiosk = (Get-Location).Path
$repo = Split-Path -Parent $kiosk
function Step($n) { Write-Host "`n=== $n" -ForegroundColor Cyan }
function Fail($m) { Write-Host "STOPPED: $m" -ForegroundColor Red; exit 1 }

Step '1. Tools'
$nodeV = Native { node -v 2>$null }
if (-not $nodeV) { Fail 'Node.js 22.13+ is not installed' }
Write-Host "node $nodeV"
if ([version]($nodeV.TrimStart('v')) -lt [version]'22.13.0') { Fail 'Node 22.13 or newer is required' }
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$vs = if (Test-Path $vswhere) { & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath } else { $null }
if (-not $vs) { Fail 'Visual Studio 2022 Build Tools with "Desktop development with C++" (MSVC and Windows SDK) not found' }
Write-Host "Visual Studio tools: $vs"
# The Microsoft Store ships a python.exe stub that exists but is not Python, so ask it for its version instead of only looking for the file.
$pyOk = $false
foreach ($c in @('python', 'py')) { if (Get-Command $c -ErrorAction SilentlyContinue) { $v = Native { & $c --version 2>&1 }; if ("$v" -match 'Python 3\.') { $pyOk = $true; break } } }
if (-not $pyOk) { Fail 'Python 3 is needed by node-gyp (the Microsoft Store stub does not count)' }

Step '2. Install packages'
Native { npm ci }
if ($LASTEXITCODE) { Fail 'npm ci failed' }

Step '3. Build native addon (MSVC)'
Native { npm run native:build 2>&1 | Tee-Object -FilePath native-build.log }
if ($LASTEXITCODE -or -not (Test-Path native\build\Release\measur_native.node)) { Fail 'native build failed: send native-build.log' }

Step '4. Verify addon (read-only calls)'
Native { node scripts\verify-native.js --json | Tee-Object -FilePath native-verify.json }
if ($LASTEXITCODE) { Fail 'addon did not load or functions are missing: send native-verify.json' }

Step '5. Dev server (signs the integrity manifest for the files as they are now)'
$out = Join-Path $kiosk 'kiosk-dev'
Remove-Item "$out\dev-session.json" -ErrorAction SilentlyContinue
$srv = Start-Process node -ArgumentList '--experimental-sqlite', '--no-warnings', "`"$repo\scripts\dev-server-kiosk.js`"", '4310', '--out', "`"$out`"" -WorkingDirectory $repo -PassThru
for ($i = 0; $i -lt 40 -and -not (Test-Path "$out\dev-session.json"); $i++) { Start-Sleep 1 }
if (-not (Test-Path "$out\dev-session.json")) { Fail 'dev server did not start' }
$link = (Get-Content "$out\dev-session.json" -Raw | ConvertFrom-Json).candidates.S1.launchUrl

Step '6. Launch the kiosk'
Write-Host 'Expect: the system check screen. Then try: Alt+Tab, Win key, plug in a USB stick, end electron.exe in Task Manager and relaunch.'
$env:MEASUR_KIOSK_DEV = '1'
Native { npx electron . $link }
Write-Host "`nKiosk closed. Send back: native-build.log, native-verify.json and a screenshot of where it stopped."
Stop-Process -Id $srv.Id -ErrorAction SilentlyContinue
