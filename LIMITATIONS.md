# Limitations (Batch 1; Batch 4 section at the end supersedes where noted)
- No browser client, UI, or media gateway: live video/screen views, camera/mic capture, WebRTC are NOT built (CAM-001..005, AUD-001/002.., SCR-001..005, LIVE-004..006, 2CAM-001..).
- No computer-vision or audio detectors: AI-001..006 etc. are unbuilt. AI inputs accepted from clients are advisory only; humans decide.
- SEB: Browser Exam Key / Config Key header verification is implemented; generation of .seb configs and key names were NOT verified against a real Safe Exam Browser (SEB-007..014 unbuilt).
- Evidence redaction (EVD-013), PDF report export, accessibility UI testing, ACC-002/003/005/006/008/012, SEC-017/018/020, INTG-001/009/011/013, ADM-001..003 are unbuilt.
- Rate limiting and the job scheduler are single-node, in-process.
- The PostgreSQL test adapter shells out to psql; production needs the `pg` package (not installable in the build environment, so the production pg path is untested here).
- Privacy/legal items (PIA content, Kenya Data Protection Act compliance, notification deadlines) need review by your DPO and counsel.
- QA-* codes are not yet mapped to dedicated services; the test suite covers lifecycle, SEB policy, evidence, incidents, streams, identity and governance.

## Added in Batch 2
- SEB-007..014 decide and audit what the client REPORTS (URLs, clipboard, printing, files, processes, capture, VM indicators). Enforcement is SEB's job and was never run in a real SEB; silence from a client proves nothing.
- Camera, microphone, screen and secondary-device checks evaluate self-reported measurements; no browser client exists to produce them.
- ID-003 and ID-005 are human-review workflows (no OCR, no face matching, no live video). Biometric methods are refused by policy (ID-012).
- ADM-001 is the back end of a policy editor (dry run), ADM-002 templates have no UI, SEC-017 is a self-assessment and not legal compliance, INTG-001 emits paths and permissions but not body schemas.
- QA-003/004/005/007/008/011/012 are not done: no real-SEB, real-camera, real-browser, load, soak, accessibility or false-positive evaluation was run. QA-006/009/010 are partial (see REGISTER).
- Found and fixed in testing: unauthenticated requests could make the server read up to 10 MB (JSON routes are now limited to 1 MB); empty policy objects wiped inherited blocks.

## Added in Batch 3
- **Nothing in this batch was run in a real browser, camera, phone, SEB client or media server.** `public/*.js` is syntax-checked and its pure functions (signing, offline buffer, clock sync, pose and speech helpers) are exercised from Node against the test server, but no WebRTC call, getUserMedia, getDisplayMedia, MediaRecorder, FaceDetector or screen API has ever executed. 41 features are marked ⬛ for this reason.
- No face-detection or head-pose model ships. AI-001/002/004 accept model output with provenance; the in-browser estimator uses only the platform `FaceDetector` API (absent in most browsers; it then sends nothing). No accuracy, lighting or demographic evaluation exists (QA-012 is the harness, not a result).
- Live video/audio is signalling + authorisation only. There is no TURN server and no media server in this repository; INTG-013 builds LiveKit-style tokens and verifies provider webhooks from public conventions that were not checked against a real product.
- QA-003/004/005/007/008/011 and SEB-019/ACC-002/ACC-003/SEC-020 are harnesses and recorders. Their matrices start at "not_run". Load and soak tests run in-process on SQLite and say nothing about production capacity. SEC-020 is an automated self-test, not a penetration test.
- Redaction (EVD-013) rewrites text, JSON and event logs. Images, audio and video only produce a manifest of regions/time ranges for an external tool.
- The shared rate limiter (SEC-007) and migration 004 were tested on SQLite only; the PostgreSQL path (`npm run test:pg`) was not run in this environment.
- Found and fixed while testing: the session guard returned a device row without its id, so companion routes saw `device.id === undefined` (batch 2 bug); the shared rate limiter's compare-and-swap could double-spend within one millisecond (fixed before release); continuous loud audio was treated as its own noise floor (fixed with a session baseline).
- Known quirk, not changed: "latest attestation wins" orders by timestamp, so two attestations of the same kind in the same millisecond have an undefined order (tests advance the clock between them).

## Batch 4 (supersedes the "unbuilt" claims above where noted)
- **Browser pages now exist** (`public/app/`): candidate, invigilator, admin, phone companion. They were run in real headless Chromium with FAKE camera, microphone and screen devices (`npm run test:e2e`). Not tested: real cameras and phones, Safari/Firefox, iOS/Android browsers, real networks, real screen readers.
- **No client-side detectors ran on real video.** The browser used for testing has no `FaceDetector` API, so face/pose/audio-indicator features (CAM-006/007, AUD-005, AI-007) stay ⬛.
- **Safe Exam Browser was never run.** The in-page guard is tested in Chromium; SEB-side behaviour and `.seb` key names are unverified (docs/SEB-GUIDE.md).
- **The real MEASUR portal was not available.** Integration is verified only against the bundled reference portal (`portal-reference/`).
- **PostgreSQL production path not run** (`pg` package could not be installed); backup/restore for the database (`scripts/backup.sh`) is untested. Evidence backup/restore is tested.
- **No real mail server, SMS gateway, pager, Vault/KMS/HSM** was available; tested against local stand-ins.
- **Open items:** QA-009 (no external penetration test) and QA-010 (no PostgreSQL restore drill).
- **Legal/institutional decisions** (PIA, DPA compliance, breach reporting, Swahili review) are yours: `HANDOVER.md`.
- Two real defects in batch 3 were found only by running the browser code and are fixed: uploads were signed without the query string, and binary bodies were hashed as text (every snapshot/recording upload would have been rejected).

## Batch 5 (see BATCH5_GAP_AUDIT.md for the full list)
- **No frontend** was added; 149 UI/UX codes are not built.
- **No performance or concurrency figure** is claimed: no load, soak, media or AI-capacity test was run.
- **PostgreSQL-specific Batch 5 code was not executed** (trigger function, catalog queries, `pg_database_size`, pool statistics). Run `npm run test:pg` and the smoke steps in `BATCH5_DEPLOYMENT_RUNBOOK.md` on a real instance.
- The "dedicated service per feature" is a code-level service module, not a separate process (`BATCH5_ARCHITECTURE.md`).
- Rate-limit buckets, optional-provider circuits, failure-isolation state and slow-query statistics are per process.
- Notification delivery in tests used a fake provider; real SMTP/SMS/portal contact lookup was not exercised.
- Malware scanning, identity-provider (OIDC discovery/rotation), and TURN/media provider behaviour need external services.
- AI model pinning (AIM-002) records and resolves the pinned version, but Batch 4 detectors run on the candidate's device, so no server-side inference output is stamped with it yet.
- Conflict-of-interest and closure-checklist enforcement are opt-in (`PROCTOR_REQUIRE_COI`, `PROCTOR_REQUIRE_CLOSURE_CHECKLIST`).
