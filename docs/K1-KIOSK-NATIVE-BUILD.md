# Building the native addon and running the kiosk (Windows first)

The addon uses N-API (`NAPI_VERSION=8`), so it is ABI-stable: build it once with plain node-gyp against your installed Node. `electron-rebuild` is not needed, and there is no module of the name the earlier recipe used.

## One command
From `kiosk/` in PowerShell (not as administrator): `powershell -ExecutionPolicy Bypass -File scripts\windows-first-run.ps1`.
It checks tools, runs `npm ci`, builds, verifies the addon, starts the dev server and launches the kiosk with a real launch link.

## By hand
Requirements: Node >= 22.13, Python 3, Visual Studio 2022 Build Tools (Desktop development with C++, Windows 10/11 SDK).
1. `cd kiosk && npm ci`
2. `npm run native:build` gives `native/build/Release/measur_native.node`.
3. `npm run native:verify` makes read-only calls; compare displays, isAdmin and the process list with reality. Add `-- --json` to share the output.
4. In the repo root: `node --experimental-sqlite --no-warnings scripts/dev-server-kiosk.js`. Build the addon BEFORE this: the integrity manifest it signs must include the `.node` file. It writes `kiosk/kiosk.config.json` and `kiosk/integrity.manifest.json` and prints launch links. Add `--host 0.0.0.0 --public http://<ip>:4310` if the kiosk runs on another machine or VM.
5. In `kiosk/`: `set MEASUR_KIOSK_DEV=1`, then `npx electron . "<launch link>"`. Dev mode needs BOTH `devMode: true` in the config and that variable.

Re-run step 4 after changing any file under `kiosk/src` or rebuilding the addon, or the integrity check will (correctly) block the kiosk. Do not pass `--no-sandbox`: the kiosk treats it as tampering.

## What has and has not been verified
- Verified on Linux: all five Windows sources compile and link under MinGW (one missing Winsock include fixed); Electron 35 runs the kiosk through handshake, signed policy, integrity check and the system-check screen against the dev server.
- NOT verified: MSVC compile, loading the addon on Windows, the keyboard hook, taskbar and gesture control, USB events, WinVerifyTrust, CPUID/SMBIOS VM detection, camera and screen capture, Start, exit and relaunch recovery.

## Production
1. `node scripts/gen-keys.js`; set `PROCTOR_KIOSK_SIGNING_KEY` and `PROCTOR_KIOSK_KID` on the server; pin the public key in `kiosk.config.json`.
2. `node scripts/build-integrity-manifest.js` after the addon is built and before packaging.
3. `node scripts/sign-update-manifest.js` per release, registered through `/v1/admin/kiosk/releases`.
4. macOS: Xcode command line tools, Developer ID signing, hardened runtime, `build/entitlements.mac.plist`.
