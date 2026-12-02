# Kiosk register (PR001–PR028)

Colours: 🟩 green = built and tested here · 🟨 yellow = partly built or only the logic is tested · ⬛ black = fully coded but cannot be compiled or run in this environment (Electron GUI, Windows/macOS native) · ⬜ blank = not built.

| PR | Feature | Status | What is tested / what is not |
|---|---|---|---|
| 001 | Borderless always-on-top window | ⬛ | `window-manager.js`, `view-manager.js`; needs Electron on a real desktop |
| 002 | Native assessment API (macOS AEAssessmentSession) | ⬛ | `assessment.mm`; needs Apple entitlement and a Mac |
| 003 | Multi-monitor enforcement | 🟨 | policy + preflight check tested; `display-guard.js` and QueryDisplayConfig untested |
| 004 | Virtual desktop / space blocking | ⬛ | shortcut rules tested; workspace guard and native hook untested |
| 005 | Focus-loss detection and shielding | ⬛ | `focus-guard.js` needs a window manager |
| 006 | Controlled exit workflow | 🟩 | exit-policy unit tests + server end-to-end (token, PIN, permit, replay, lockout) |
| 007 | Low-level keyboard hook | 🟨 | rule builder tested; `keyboard_hook.cc` / `event_tap.mm` uncompiled |
| 008 | Screen capture and recording block | ⬛ | `capture-guard.js`, `setContentProtection`; see limitations |
| 009 | Clipboard purge and lock | ⬛ | `clipboard-guard.js` needs Electron |
| 010 | Context menu / drag-drop disable | ⬛ | webview guard needs Electron |
| 011 | USB and peripheral monitoring | 🟨 | classify/diff/keystroke-timing logic only partly tested; SetupDi watcher untested |
| 012 | Approved accessibility whitelist | 🟨 | used by scanner and preflight; own unit tests not written |
| 013 | VM and hypervisor detection | 🟩 | scoring + judging tested (Hyper-V root partition is not flagged); live probes untested |
| 014 | Prohibited process scanner | 🟩 | terminate/block/flag, protected processes, failed-kill escalation (a bug found and fixed) |
| 015 | Companion watchdog | 🟨 | alert/restore on vanished kiosk tested over a real socket; clean-exit proof and relaunch not |
| 016 | Debugger and injection defence | 🟨 | `antiDebugFindings` and manifest verify tested; native module listing untested |
| 017 | Browser/WebView hardening | ⬛ | `webview-guard.js` needs Electron |
| 018 | Clock and time-zone verification | 🟩 | NTP packet maths, fallback, jump/zone/skew detection tested |
| 019 | Domain and IP whitelisting | 🟨 | policy + `hostAllowed` tested; `network-guard.js` session hooks untested |
| 020 | VPN and proxy detection | 🟨 | analyser written; tests not written |
| 021 | Hardware-bound media lock | 🟨 | decision logic written; tests not written; camera hardware untestable |
| 022 | Pre-flight engine | 🟩 | pass/fail/throw/subset-rerun/USB policy tested, server admission tested |
| 023 | WebRTC pipeline and adaptive bitrate | 🟨 | ABR controller tested; the renderer WebRTC code is untested |
| 024 | Immutable violation logger | 🟩 | chain verified by the real server, forgery detected |
| 025 | Offline encrypted buffering | 🟩 | encrypted store, ordered sync, offline/recover, chain-refusal handling tested |
| 026 | Crash and reboot recovery | 🟩 | journal replay order, stale-lock detection tested; real registry/taskbar undo untested |
| 027 | Auto-updater with signature pinning | 🟩 | manifest signature, rollback, host, hash, size, pinned signer tested; real installer untested |
| 028 | Remote intervention hooks | 🟩 | verify/replay/ordering/ack tested; real WebSocket round trip with the server tested |

Server side (`PRO-KSK-001..013`) is 🟩 for the paths exercised by `tests/kiosk-backend.test.js` and `tests/kiosk-ws.test.js`; policy overrides, watchdog alerts and heartbeat cross-checks have code but no dedicated tests (🟨).
