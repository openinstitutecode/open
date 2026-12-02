# Handover: batch K1 (kiosk mode)

Built on g3. Adds `kiosk/` (Electron app, native addons, watchdog, tests), `PRO-KSK-001..013`, `routes-kiosk.js`, `kiosk-ws.js`, migration 013, `public/kiosk-bridge.js`.

Run: server tests `node --test --test-concurrency=1 --no-warnings tests/*.test.js` in the repo root; kiosk tests the same command inside `kiosk/`.

Next for a real machine: build the native addons (see native build doc), run the kiosk against a dev server on Windows, then macOS, and fix what the first real run shows. Write tests for vpn-detect, usb-monitor, media-lock, accessibility and the guards with a fake Electron.

Changes to existing files: events catalogue (+47 kiosk events), service manifest, waiting-room admission rule, pentest sample modulus (26), migration test names (014/015).
