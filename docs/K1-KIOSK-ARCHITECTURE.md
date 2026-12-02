# MEASUR Kiosk (batch K1) — architecture

## Shape
Electron (>= 35, Node 22) desktop app in `kiosk/`, plus server services `PRO-KSK-001..013` in `src/services/kiosk/`.

- **Main process** (`kiosk/src/main`): `app-controller.js` conducts boot → crash recovery → handshake → verify signed documents → build policy → start guards → pre-flight → start exam → shutdown. Guards (shortcut, focus, display, clipboard, capture, network, workspace, webview) are separate classes.
- **Two views in one window.** An untrusted `WebContentsView` loads the exam page; a trusted local view hosts the kiosk UI (pre-flight, warnings, exit dialog). A hidden window runs the media pipeline (camera/mic/screen to the existing proctoring service).
- **Preload bridges** expose a small `window.measurKiosk` API. The exam page can only call `request()` for `/v1/live/*` (never `/v1/live/kiosk/*` or `/media/*`).
- **Native addons** (`kiosk/native`, node-addon-api): Windows (low-level keyboard hook, taskbar, WinVerifyTrust, CPUID/SMBIOS, USB, display config) and macOS (CGEventTap, AEAssessmentSession, presentation options, libproc, IOKit). Every native call has a JS fallback.
- **Watchdog** (`kiosk/src/watchdog`): a separate process on a private socket. If the kiosk dies without an HMAC-proven clean exit it alerts the server, replays the recovery journal, and may relaunch.

## Trust model
1. **Server-signed documents** `{payload, kid, sig}` (Ed25519 over canonical JSON). Types: `kiosk-policy`, `blocklist`, `exit`, `update`, `command`, `integrity`. The kiosk ships pinned public keys (`KeyRing`); nothing server-originated is trusted without a signature, not even over TLS.
2. **Session auth**: launch token → handshake (ticket) → pre-flight → start (session token + signing key). Every in-exam request is HMAC-signed with a per-device counter (existing PRO-INT-010). Expiring tokens renew through a derived renew secret.
3. **Hash-chained event log**: `chainHash = sha256(prev|seq|type|severity|occurredAt|digest)`, `sig = HMAC(logKey, hash)`. The server derives `logKey` per session+instance, recomputes every hash, and records `kiosk_log_gap` / chain breaks. Offline events sit in an AES-256-GCM SQLite buffer and sync in order; chain refusals keep records and re-send, only unknown types are parked.
4. **Machine binding**: first handshake binds a machine fingerprint to the session; a second machine is refused (`machine_mismatch`). A relaunch on the same machine resumes (new instance, old tokens revoked).
5. **Exit**: only by signed exit token (server on submit, supervisor PIN checked on the server against a salted hash, or an invigilator permit that works offline as a pasted code). PIN attempts are rate-limited on both ends.
6. **Commands**: signed, sequenced, expiring documents pushed over WebSocket (`/v1/live/kiosk/ws`, `src/api/kiosk-ws.js`) with polling fallback; replays and reordering are refused; acks are stored.

## Server services
| Code | Key | Job |
|---|---|---|
| 001 | kioskSigning | Ed25519 signing, public key set, rotation |
| 002 | kioskPolicy | per-exam policy + overrides, signed |
| 003 | kioskLaunch | launch link, redeem, ticket, derived secrets |
| 004 | kioskPreflight | store/judge pre-flight reports |
| 005 | kioskStart | start / resume / renew |
| 006 | kioskChain | ingest + audit hash-chained events |
| 007 | kioskExit | exit tokens, supervisor PIN, permits |
| 008 | kioskCommands | signed command queue, ack, push |
| 009 | kioskBlocklist | versioned signed blocklist |
| 010 | kioskUpdates | release registry, signed update manifest |
| 011 | kioskHeartbeat | cross-checks heartbeat vs kiosk events |
| 012 | kioskWatchdog | watchdog alerts |
| 013 | kioskReport | reviewer report with chain audit |

Migration `013_kiosk.sql` (additive, 13 tables). Waiting-room admission requires a passed kiosk pre-flight when the exam profile demands kiosk mode.
