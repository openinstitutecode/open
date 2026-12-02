# Handover: batch K1d (kiosk hardening, ready for integration)

Built on K1c. Scope: review of the proctoring service + kiosk, Windows defects, partial/undone items, test gaps.

## Results
- Server suite: 623 tests, 623 pass, 0 failures (K1c had 8 failures that were labelled "pre-existing"; all are fixed or corrected, see below).
- Kiosk suite: 69 tests, 0 failures (60 + 9 new in `tests/windows-recovery.test.js`).
- Windows C++ (five files): compile warning-free under MinGW, link with only `napi_*` unresolved. NOT built with MSVC, NOT run on Windows.

## Windows: what was wrong and what changed
| # | Defect (found by code review) | Fix |
|---|---|---|
| 1 | Watchdog built its `Restorer` without the native addon. After a kiosk crash on Windows `taskbar_show` returned false (taskbar stayed hidden) and `gesture_restore` returned true while doing nothing, then cleared the journal entry. | Watchdog loads the addon; Restorer falls back to restarting the Windows shell only if needed; `gesture_restore` is honest. |
| 2 | Edge-swipe previous value was kept only in memory, so a crash lost it. | `AllowEdgeSwipe` is now a journaled registry value (previous value on disk). Native gesture call is no longer used on Windows. |
| 3 | `WinVerifyTrust` checked embedded signatures only. Most Windows DLLs are catalog-signed, so the module scan would flag them as foreign (critical) on every PC. | Catalog lookup and verification added (`process.cc`); JS accepts any validly signed library, flags unsigned/invalid ones. |
| 4 | Hyper-V root-partition test read EBX bit 20 (not a root-only privilege), which could make a guest look like a physical host. | Uses EBX bit 12 (CpuManagement), as the Linux kernel does. **Unconfirmed on real hardware.** CPUID guarded for Windows on ARM. |
| 5 | Keyboard-hook and USB threads could hang start/stop (polling start-up, `g_threadId` race, unwatch before window creation), leak the event payload, and keep Node's loop alive. | Promise-based start-up handshake, stop flag, `PostThreadMessage`, payload freed, `Unref`. `watchUsb` now throws if notifications cannot register; the USB monitor keeps polling. |
| 6 | Taskbar work area was never restored after un-hiding. | Saved/computed and restored; removed the "Button/Start" window hack that could hide another app's window. |
| 7 | `listModules` returned a sparse array; `listListeners` ignored IPv6 and table-size races; SMBIOS parse unbounded. | Fixed. |
| 8 | Watchdog relaunch inherited `ELECTRON_RUN_AS_NODE=1` (relaunched kiosk would start as plain Node); unpackaged relaunch lacked the app path. | `relaunchEnv()`; `#relaunchArgs()`. |
| 9 | `dev-server-kiosk.js` used `URL.pathname` (breaks on paths with spaces, e.g. `C:\Users\Silas Onyango\...`). | `fileURLToPath`. |
| 10 | `windows-first-run.ps1` would abort on the first stderr line from npm/node-gyp under Windows PowerShell 5.1; Python check accepted the Microsoft Store stub. | Native commands judged by exit code; real `python --version` check. |
| 11 | Packaged `.node` inside asar. | `asarUnpack`. |

## Other fixes
- **Real bug:** the officer console posted to `/v1/incidents/:id/candidates`, which does not exist; the route is `/v1/b8/desk/incidents/:id/candidates`. Fixed. The route-consistency checker (UX-019) now ignores query-string helpers and accepts paths whose last segment is chosen at run time or that are a base prefix of a real route; this is looser than before, so it can no longer catch a typo in the last segment of such a path.
- Manifest: area `B9-REG` was claimed by no unit (test 88).
- Front end: 12 controls given accessible names; `<main>` in the static shell; QR codes and the diagram preview no longer use `innerHTML`; a placeholder string tripped the secret scanner.
- API errors are now announced once, centrally (`api:error` in `g1-core.js`, handled in `g1-shell.js`). The B8 loading/announcement audits recognise the G1 shell's central loading bar and announcements instead of demanding a wrapper in 30 files; they still flag files when that layer is missing (`tests/k1d-frontend-audits.test.js`). Focus audit likewise recognises the shared `g1.css` ring.

## Still open (be honest in integration)
1. **Windows has never run the code.** Use the checklist in `kiosk/UNTESTED-WINDOWS.md`. Items 2, 3 and 6 there are the likeliest surprises.
2. Kiosk modules still without tests: `vpn-detect`, `usb-monitor` (only the new fallback), `media-lock`, `accessibility`, and the main-process guards (clipboard, capture, display, focus, shortcut, webview, network, window-manager). A first attempt to write these was interrupted; they are the next batch.
3. macOS addon never built; Swahili strings unreviewed. The G4 browser screens now render against seeded EX1 data, but the Electron protocol handoff, published installer, and native lockdown still need platform testing.
4. The module-scan rule now trusts any valid Authenticode signature. A malicious DLL signed with a purchased certificate would pass; the pinned-signer option remains the strict route.
5. The B8 UX audits are static heuristics; real screen-reader and slow-network checks are still manual.
