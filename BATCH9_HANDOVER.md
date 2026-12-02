# Batch 9 handover

Batch 9 finishes the last 11 catalogue items that Batch 8 left open: **6 partial** and **5 unbuilt**. After it, the catalogue (589 rows) has **no partial and no unbuilt row**: 🟩 411, ⬛ 49, 🟦 129 (carried from Batch 8, see below). Details per item are in `BATCH9_FEATURE_REGISTER.md`.

## What was finished

| | Code | Feature | Service | Why this colour |
|---|---|---|---|---|
| 🟩 | CAN-012 | Secondary-camera pairing page | `b9CanPairing` | Page opened in Chromium; the drawn QR code was decoded by OpenCV back to the exact link; a second browser context paired as the phone. |
| 🟩 | CAN-013 | Secondary-camera preview | `b9CanPreview` | Phone page measures real fake-camera frames; the server judges them; the page draws the coarse picture. |
| ⬛ | CAN-014 | Safe Exam Browser verification page | `b9CanSeb` | Verification tested with generated keys and a Chromium that sends the same headers. **Never run inside a real Safe Exam Browser.** |
| 🟩 | CAN-022 | Emergency interruption workflow | `b9CanEmergency` | Full flow through API and Chromium: pause without using the allowance, staff alert, ready, staff close, lost time added back. |
| 🟩 | CAN-024 | Session resumption confirmation | `b9CanResume` | Dropped connection (same device resumes, another device refused), paused, locked and emergency paths, in API and Chromium. |
| 🟩 | AIM-002 | Model version pinning | `b9ModelPinEnforcement` | Wired into every detector sample (face presence, face count, head pose, obstruction); stamps the pinned model. |
| ⬛ | DB-020 | Database failure recovery | `b9DbRecovery` | Logic fully tested against a flaky SQLite adapter and a fake `pg` module. **Never run against a real PostgreSQL that is stopped and started.** |
| ⬛ | AUT-004 | Token revocation strategy | `b9TokenRevocation` | Back-channel logout, session-id revocation and RFC 7662 introspection tested against a stand-in identity provider. **Never run against your real one.** |
| 🟩 | EVD-019 | Evidence redaction (image, audio, video) | `b9MediaRedaction` | Tested on real media: the output is decoded to prove the rectangle is black, the silence silent, the rest intact. |
| 🟩 | SEC-004 | CSRF enforcement | `b9Csrf` | Enforced in the request pipeline; proven with a real cross-site page in Chromium. |
| 🟩 | QA-003 | Unit-test expansion | `b9UnitCoverage` | Real unit tests added, plus a coverage gate with a recorded baseline. |

## Things that change behaviour (read before deploying)

1. **CSRF rule (SEC-004).** Every `POST/PUT/PATCH/DELETE` with a body must now send `Content-Type: application/json` (except routes declared binary). Anything else is refused with **415**. This is deliberate (it blocks the no-preflight `text/plain` trick) but it will break any client that sent JSON without the header. Requests with an `Origin` that is not this site or a configured CORS origin get **403** even with a valid token. Seven older tests and one internal probe were sending bodies without the header; I changed them.
2. **Model pins (AIM-002).** If a model is pinned for a detector, samples reporting a different name, version or file digest are **refused** (`model_not_pinned`). `PROCTOR_MODEL_PIN_MODE=warn` accepts and flags; `off` disables; `PROCTOR_REQUIRE_MODEL_PIN=1` also refuses detectors that have no pin. Default: enforce where a pin exists. The server cannot see what a browser really ran; it checks what the device claims.
3. **Database layer (DB-020).** `src/index.js` now wraps the database with retries and a circuit breaker, waits for the database at start-up, and the PostgreSQL adapter handles dropped idle connections (before this, a PostgreSQL restart could crash the process with an unhandled `error` event). During an outage requests get **503** with `Retry-After`. `PROCTOR_DB_RETRY=0` turns the wrapper off.
4. **Portal sign-out (AUT-004).** A back-channel logout never ends a running exam by default; the candidate is noted in the log. `PROCTOR_LOGOUT_AFFECTS_EXAM=1` makes it end their exam session tokens as well.
5. **Migration 010** adds 13 `b9_*` tables only (down script included). No existing table is altered.

## New configuration

`PROCTOR_MODEL_PIN_MODE`, `PROCTOR_REQUIRE_MODEL_PIN`, `PROCTOR_DB_RETRY`, `PROCTOR_DB_POOL_MAX`, `PROCTOR_DB_CONNECT_TIMEOUT_MS`, `PROCTOR_DB_STATEMENT_TIMEOUT_MS`, `PROCTOR_DB_RETRIES`, `PROCTOR_DB_RETRY_BASE_MS`, `PROCTOR_DB_RETRY_CAP_MS`, `PROCTOR_DB_RETRY_TOTAL_MS`, `PROCTOR_DB_BREAKER_THRESHOLD`, `PROCTOR_DB_BREAKER_COOLDOWN_MS`, `PROCTOR_DB_WAIT_AT_START_MS`, `PROCTOR_BACKCHANNEL_LOGOUT`, `PROCTOR_LOGOUT_AFFECTS_EXAM`, `PROCTOR_OIDC_INTROSPECTION_URL`, `PROCTOR_OIDC_CLIENT_ID`, `PROCTOR_OIDC_CLIENT_SECRET`, `PROCTOR_OIDC_INTROSPECTION_FAIL` (`open`/`closed`), `PROCTOR_OIDC_INTROSPECTION_CACHE_SEC`. Media redaction uses `ffmpeg` and `ffprobe` on the PATH (`PROCTOR_FFMPEG`, `PROCTOR_FFPROBE` to override); PNG works without them.

## How to turn the black items green

- **DB-020:** with a disposable PostgreSQL, run `DATABASE_URL=postgres://... node scripts/db-outage-drill.js`. It puts a TCP proxy in front of the database, cuts every connection, refuses new ones, restores them, and checks the process survives, reads fail with 503 then recover, and the outage is recorded. Needs `npm ci` for `pg` (it could not be installed in the build environment).
- **AUT-004:** register `https://<host>/v1/auth/backchannel-logout` as the back-channel logout URI at your identity provider, set `PROCTOR_OIDC_ISSUER`, `PROCTOR_JWT_AUDIENCE` and (for introspection) the three `PROCTOR_OIDC_*` values, sign in, then sign out at the provider and watch `GET /v1/b9/auth/revocations`. `GET /v1/b9/auth/revocation-strategy` lists what is still missing.
- **CAN-014:** open `/app/me.html` inside a real Safe Exam Browser started from the launch link and press “Check now”.

## Testing

- Final run: `npm test` and the browser suite (`tests/e2e`) are green; see the numbers at the end of this file.
- New unit tests (`tests/unit-*.test.js`, `npm run test:unit`) call each service factory directly with a stub context: no server, no database.
- `npm run test:coverage` runs the whole suite with coverage and applies the gate in `src/lib/coverage.js` against `docs/coverage-baseline.json` (no overall or per-file regression; floors 95% lines, 80% branches, 85% functions). `npm run test:coverage:update` re-records the baseline after a passing run.
- **Honest note on QA-003:** coverage went from lines 98.0% → 98.6%, branches 84.3% → 84.8%, functions 87.3% → 87.8%. About 2,700 untested branches remain, mostly in session, identity, live and integration services (`node scripts/coverage-gate.mjs` prints where the next tests buy most). QA-003 is now *expanded and protected from regression*, not finished in an absolute sense; coverage also does not prove a test checks the right thing.
- Four older tests had to change because of the new migration or the CSRF rule (migration numbers in the orchestration test, a table-count threshold, three clients now sending `Content-Type`). A fifth (service inventory) needed the new B9 areas registered in `src/lib/service-manifest.js`.

## Browser evidence, and what was NOT done

- Chromium is available in the build environment this time, so the five new pages, the CSRF attack and the media redaction were verified for real. In addition `tests/e2e/batch9-console-sweep.test.js` opens **all 176 sections** of the four console pages in Chromium and fails on any script error or server 5xx.
- That sweep is smoke evidence only. I did **not** upgrade the 129 🟦 Batch 8 rows to 🟩: their sections were opened, but not each fed valid input and checked for the right result. That is still open.
- Not exercised anywhere: a real phone camera or QR scan, a real Safe Exam Browser, real PostgreSQL, a real identity provider, footage recorded by real browsers or phones (redaction was proven on synthetic media made by ffmpeg 6.1.1).
- Media redaction cannot find faces or documents by itself: a person chooses the rectangles and times.

## New routes (all under `/v1/b8/me/...`, `/v1/b8/desk/...`, `/v1/b9/...`, plus `/v1/auth/backchannel-logout` and `/v1/live/companion/frame-check`)

Candidate: secondary pairing (status, code, remove, history), preview (status, confirm), SEB (status, verify, launch, instructions), emergency (kinds, declare, status, ready), resume (status, confirm). Desk: candidate emergencies (list, acknowledge, close), resume requests (list, handled). Ops: DB recovery (status, history, drill), CSRF (assessment, refusals), model pin (coverage, exceptions), revocation (strategy, recent, revoke session), media redaction (create, list, get, capabilities), unit coverage (ingest, latest, history, inventory).

## Final numbers

`npm test`: 539 tests, 539 pass, 0 fail. Browser suite (`tests/e2e`): 8 tests, 8 pass. Coverage gate: passed, baseline recorded in `docs/coverage-baseline.json`.
