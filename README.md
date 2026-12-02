# MEASUR Proctoring Subsystem — Batch 1

Standalone proctoring / lockdown / invigilation backend for the MEASUR LMS. Node 22, ES modules, no runtime dependencies except `pg` for production PostgreSQL.
Every feature code is its own service in `src/services/<area>/PRO-<CODE>.*.js`; `REGISTER.md` / `REGISTER.html` / `REGISTER.json` is the feature register
(green = built, yellow = partial, blank = unbuilt). A service is only shown as built when an automated test references its code.

## Run
    cp .env.example .env   # fill secrets, then export the variables
    npm install pg         # production only (tests need nothing)
    npm run migrate        # applies migrations/*.sql
    npm start

## Local demo
    node --experimental-sqlite --no-warnings scripts/dev-server-g6.js 4300
Open `http://localhost:4300` for the seeded role picker and the separate kiosk / Batch G6 screen shortcuts. Each account enters its role-specific workspace in the G1 application shell; G6 admin routes are loaded as an extension of that shell. The native exam kiosk is a separate Electron app and needs a signed platform installer. The demo runs on in-memory SQLite with temporary tokens; do not use it for real exams or in production.

## Test / register
    npm test               # SQLite (node:sqlite), 77 tests
    npm run test:pg        # same suite against real PostgreSQL (needs a local cluster, see tests/pg-adapter.js)
    node --experimental-sqlite --no-warnings scripts/gen-register.js

## Integration (portal)
Portal calls with a JWT signed by `PROCTOR_JWT_SECRET` (claims `sub`, `role`, `inst`, `student_ref`, `amr`). Sync exams and rosters with
`POST /v1/sync/exams` and `POST /v1/sync/exams/:examId/roster` (role `service`). Events go back to the portal as signed webhooks
(`x-proctor-signature: t=<ms>,v1=<hex>`, HMAC-SHA256 over `${t}.${body}`). Routes are listed in `src/api/routes.js`; each declares its permission.

## Deployment notes
Run ONE instance with `PROCTOR_JOBS=1` (scheduler and rate limits are in-process). Put it behind TLS. Back up the database AND the evidence directory
together and keep the evidence keys separately. Set `PROCTOR_REQUIRE_PIA=1` and approve a privacy impact assessment before monitored exams (Kenya DPA 2019: have counsel review).

## Honest limitations
See LIMITATIONS.md.

## Batch 2 additions
SEB policy evaluation (SEB-007..014, 018), camera/mic/screen preflight and consent, secondary-camera workflows, identity (ID-003/005/012), accessibility routes
(ACC-005/006/008/012), policy preview and templates, Kenya DPA self-assessment, OpenAPI contract (`GET /v1/integration/contract`), production readiness gate
(`GET /v1/admin/production-readiness`), and QA suites for security, recovery, retention, migrations and unit behaviour. Migration `003` adds `session_attestations` and `policy_templates`.

## Batch 3 additions
See `BATCH3.md` for every feature with its status box. New: live media signalling (webcam, screen, microphone, second camera, camera wall), on-device/isolated AI intake and four real detectors (obstruction histogram, head-pose sustain, energy VAD, screen-burst), second-camera workflows (phone, USB, placement preview, camera roles, clock sync), audio gate and retention, screen-recording continuity, redaction, vendor governance, practical assessments, PDF export, shared rate limit store and QA harnesses.
- Apply `migrations/004_media_ai_governance.sql` (down script included). New env: `PROCTOR_SHARED_RATE_LIMITS`, `PROCTOR_VIDEO_PROVIDER`, `PROCTOR_ICE_SERVERS`, `PROCTOR_VIDEO_URL/API_KEY/API_SECRET/WEBHOOK_SECRET` (see `.env.example`).
- Browser code lives in `public/` and is served from `/client/<name>.js`; it has not been run in a browser.
- New policy keys (all default off): `webcam.requirePreview`, `secondaryCamera.requirePlacementPreview`, `secondaryCamera.restrictedToExams`, `secondaryCamera.view`.
- New permissions: live.media.view(.assigned), audio.live.view(.assigned), practical.assess(.assigned), camera.confirm(.assigned), redaction.manage, vendor.manage, pentest.run, qa.run, qa.view, ai.eval, ai.jobs.manage, video.manage.


## Batch 4 additions (quick start)
- **Pages** (served by the service): `/app` (index), `/app/candidate.html?exam=ID#token=…`, `/app/invigilator.html?exam=ID#token=…`, `/app/admin.html#token=…`, `/pair#…` (phone, opened from the QR code).
- **Docs**: `docs/INTEGRATION.md`, `docs/DEPLOYMENT.md`, `docs/OPERATIONS.md`, `docs/PRIVACY.md`, `docs/SEB-GUIDE.md`, and `HANDOVER.md` (what you must still do).
- **Reference portal**: `npm run portal:reference` (demo sign-in, pull API, webhook receiver).
- **Tests**: `npm test` (unit/integration) and `npm run test:e2e` (real Chromium with fake camera, microphone and screen; skipped automatically if no browser is available; set `PLAYWRIGHT_ROOT` to the folder that contains the `playwright` package).

## Batch 6

See `BATCH6_HANDOVER.md` (what was built, what is wired, what is untested and why), `BATCH6_FEATURE_REGISTER.html` (coloured register) and `docs/BATCH7_PLAN.md` (what to build next).

## Batch 7

133 more features (`src/services/b7`), a support console (`/app/support.html`), 177 routes (`src/api/routes-b7.js`) and migration 008. See `BATCH7_HANDOVER.md`, `BATCH7_FEATURE_REGISTER.md` and `docs/BATCH8_PLAN.md`. `npm test` runs 343 tests.

## Batch 8

136 more features (`src/services/b8`), four pages (`/app/review.html`, `/app/desk.html`, `/app/console.html`, `/app/me.html`) on a shared client (`public/app/ui8.js`), 218 routes under `/v1/b8` (`src/api/routes-b8.js`) and migration 009. A new register colour, **BLUE**, marks a back end that is tested through the API behind a page that has not been opened in a browser. See `BATCH8_HANDOVER.md`, `BATCH8_FEATURE_REGISTER.md` and `docs/BATCH9_PLAN.md`.
