# Windows kiosk code: UNTESTED ON A REAL WINDOWS MACHINE

**Batch K1d status.** A code review of every Windows path found and fixed the defects listed in `docs/K1D-HANDOVER.md` (crash recovery, module signatures, Hyper-V root bit, hook/USB thread lifecycle, taskbar work area, PowerShell script, dev-server paths). All five `.cc` files compile warning-free under MinGW and link with only `napi_*` unresolved; 9 new kiosk tests pin the JavaScript decisions. **That is not the same as "solved on Windows":** nothing here has executed on Windows, so the first real run is still required. Do not report the Windows work as finished until `scripts\windows-first-run.ps1` has completed on a real PC and the checklist at the bottom has been ticked.

None of the Windows-specific code has run on Windows. Treat everything below as a first draft that needs building, running and debugging.

## What was checked, and how
- `native/win/*.cc` (five files): compiled and linked with MinGW-w64 on Linux against the real Win32 and N-API headers. One real compile error was found and fixed (missing Winsock include in `process.cc`). Only the `napi_*` symbols, which Node provides at load time, remained unresolved.
- Electron 35 ran the kiosk's JavaScript on Linux against the dev server: handshake, signed policy, integrity check, system-check screen, and the new interface.

## What was NOT checked
- Compilation with MSVC (Visual Studio 2022) and with node-gyp.
- Loading `measur_native.node` into Node or Electron on Windows.
- Keyboard hook (blocking Alt+Tab, the Windows key, Ctrl+Esc), taskbar hiding, gesture and desktop-switch control.
- USB arrival/removal events, process and module listing, listening-port listing, WinVerifyTrust signature checks.
- Virtual-machine detection (CPUID, SMBIOS), display counting, capture-protection state.
- Camera, microphone and screen capture, Start, exit codes and PIN, relaunch recovery, the updater, the installer.
- `scripts/windows-first-run.ps1` has never been executed.

## How to run the first test
From `kiosk/` in PowerShell (not as administrator): `powershell -ExecutionPolicy Bypass -File scripts\windows-first-run.ps1`
Then see `docs/K1-KIOSK-NATIVE-BUILD.md`. Keep `native-build.log` and `native-verify.json` when reporting a problem.

## Also untested
- `kiosk/src/renderer/ks-i18n.js`: the Kiswahili wording is a draft and has not been reviewed by a native speaker.
- `public/app/g4-kiosk.js`: candidate setup, invigilator fleet and admin setup screens have been smoke-tested against seeded EX1 data in a live browser session. This proves only that the browser pages render; no signed installer release is published, and Electron handoff/native lockdown has not been exercised on Windows or macOS.

## Checklist for the first real Windows run (K1d)
1. `native-build.log` ends without errors under MSVC; `native-verify.json` lists every Windows function.
2. `listModules` result: `kernel32.dll` and `user32.dll` have `valid: true` and `systemSigned: true` (this proves the catalog-signature fallback). If they are `false`, the module scan will raise false positives; set `policy.integrity.blockInjection` to false until fixed.
3. `vmSignals` on a physical PC with Hyper-V/VBS on: `rootPartition: true`; inside a Hyper-V guest: `false`. (Bit changed from EBX 20 to EBX 12 in K1d from the TLFS/Linux layout; unconfirmed.)
4. Start the kiosk, then kill `electron.exe` in Task Manager: the watchdog must bring the taskbar back (native path), and the taskbar must come back with the full-height work area after a normal exit.
5. Alt+Tab, Win, Ctrl+Esc are swallowed; plug in a USB stick: an event arrives within a second (not only on the poll).
6. Touch-screen edge swipes: the policy value `AllowEdgeSwipe` is read by Explorer at sign-in, so it may not take effect until the next sign-in. Check, and document the result.
7. `windows-first-run.ps1` completes under Windows PowerShell 5.1 and PowerShell 7 (it has never been executed).
