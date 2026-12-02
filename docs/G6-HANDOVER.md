# Batch G6 handover: real screens for generated pages, and two new features

**Status: checkpoint, not complete.** The request was 10,000 new frontend lines. This batch delivers **6,263 lines** of frontend
(6,023 non-blank): 5,586 of JavaScript in 16 modules and 100 of CSS in `g6-admin.css`, plus about 1,300 lines of backend, tests and scripts.
That is about 60% of the number asked for. The generated pages still left are listed below. Nothing here is a skeleton:
every screen was loaded in a real Chromium against the real backend, and 19 real actions were driven end to end (see "How it was checked").

## What was replaced
22 generated pages now have real screens. Each fixes a problem the generated page had.

| Page (code) | What was wrong with the generated page | Where |
|---|---|---|
| Services (FE-OPS-001) | No way to assign an owner (every owner starts "UNASSIGNED"); isolation release needed a typed name | g6-services.js |
| Resources and settings (FE-OPS-002) | Raw objects | g6-services.js |
| API catalogue (FE-OPS-003) | 1,175 routes as raw columns; a retirement mark could be made but not withdrawn (no route) | g6-api.js |
| Message templates (FE-OPS-006) | Code, purpose, language typed from memory; no history, no preview | g6-messages.js |
| Send and track messages (FE-OPS-007) | Lookup by typed id; no list; could not plan a message | g6-messages.js |
| Database health (FE-OPS-008) | Raw findings with no advice | g6-database.js |
| Exam sessions (FE-OPS-009) | "End expired sessions" sent `{}`, which the server treats as a rehearsal, so it never ended anything | g6-database.js |
| AI controls (FE-OPS-010) | Switching an ability off needed its name typed; abilities were not listed anywhere | g6-ai.js |
| Logs and certificates (FE-OPS-023) | No filtering; no way to run a certificate check | g6-diagnostics.js |
| Model drift (FE-OPS-024) | Sent a metric and a value; the server builds a baseline from a date window of 50+ readings | g6-ai.js |
| Record versions (FE-OPS-025), Build check (FE-OPS-026) | Kind and id typed from memory; no build could be recorded | g6-diagnostics.js |
| School portal link (FE-INT-001) | Contract check sent no interactions (always 400); case id typed; shapes could not be added | g6-portal.js |
| Sign-in provider (FE-INT-002) | Sent `metadata` where the server reads `document`; key and claim checks omitted required fields | g6-identity.js |
| Camera and screen (FE-INT-003) | Session id typed; live-view check omitted `kind` and `purpose` (always 400); tidy ran with no confirmation | g6-media.js |
| On call and runbooks (FE-INT-005) | "Put someone on call" sent `userRef` and `until`; the server needs person, contact, start and end | g6-oncall.js |
| Service levels (FE-INT-006) | Target "from 0 to 1"; the server takes a percentage, so 0.995 would set a target of under 1% | g6-slo.js |
| Quality checks (FE-INT-007) | About twenty unrelated buttons | g6-quality.js |
| Speed checks (FE-INT-008) | "Not during an exam" was a heading, not a guard | g6-perf.js |
| Operations tools (FE-INT-009) | Backup check and restore practice sent `{}` (400, "dir required"); orphan quarantine ran with one click | g6-perf.js |
| Media providers (FE-INT-020), Portal lookups (FE-INT-021) | Raw adapter list; exam and candidate typed | g6-identity.js |

## Two new features (found by comparing the register with what proctoring providers publish)
- **Staffing plan** (PRO-G6-STF-001, FE-PLN-001): invigilators were only recorded against live sessions, so nobody could see before an exam
  whether there would be enough. Enrolled candidates against rostered invigilators at a ratio per exam (default 25, range 5 to 100), one spare once three or more are needed.
- **Review turnaround** (PRO-G6-REV-001, FE-PLN-002): per-exam tier (urgent 3 h, priority 12 h, standard 72 h; **these hours are my choice, not the institution's**) and a
  board of overdue, due-soon and on-track cases with the on-time share over 30 days.
- **Not built:** mid-exam knowledge challenge questions (found in the research). Needs candidate-side screens and a source of facts to ask about.

## Backend changes (all tested)
- `GET /v1/admin/sessions`, `/v1/admin/notifications`, `/v1/admin/thresholds`, `/v1/admin/b6/build-manifests`, `/v1/admin/b7/runbook-runs[/:id]`, `/v1/admin/b7/integration/incidents`,
  `/v1/admin/notification-templates/:code/versions/:version`; `POST /v1/admin/b7/runbooks/import`; `DELETE /v1/admin/api/deprecations`; kill switches also return the abilities.
  Lists exist so a screen can offer a choice instead of asking for an id.
- `/v1/g6/*`: the two new features (new permissions `turnaround.view|manage`, `staffing.view|manage`).
- Migration 014: 16 indexes the Database page's index check found missing (the check now passes). Migration 015: four tables for the new features.
- **Static app files now have their own rate class** (PRO-SEC-007). The web app is about 130 files and the shared public bucket allowed 60 in a burst, so a
  page load could be refused with HTTP 429. This is a production risk for a campus network behind one address, found because the admin app got large enough to hit it.
- Fixes found by testing: a server answer with a top-level `body` key is taken as the whole response (the template version route wraps it in `template`);
  service ownership errors named the wrong rule; SLO targets for a promise with no data were missing; on-call cover now says which parts it checked.
- Two bugs in earlier shared code, found because G6 used them: every table printed the word "null" under it when it had one page or fewer, and every form field without a hint printed "null".
- Tests changed: two migration tests assumed 013 was the newest migration; they now compute it. The loading-state audit accepts `region()` (a `withLoading` wrapper).

## How it was checked
- Real Chromium (bundled via npm, not shipped) against `scripts/dev-server-g6.js`: `scripts/g6-browser-smoke.mjs` loads every page and tab and reports page errors, console errors and failed requests (none);
  `scripts/g6-browser-flows.mjs` drives 19 actions (set an owner with a version check; publish a template version and see the diff; stop a queued message; withdraw an API retirement; switch an AI
  ability off and on; record and compare a build; add an overlapping on-call shift; follow a runbook to the end; change a promise in percent; add and re-add a message shape; open a session and ask about a live
  view; refuse a heavy test while a candidate is writing; a missing backup folder; sign-in metadata with a wrong issuer; roster staff and refuse a duplicate; set a review tier). All pass on a clean server.
  Flows are not repeatable on the same server run (restart `dev-server-g6.js` first). Needs `puppeteer-core` and `@sparticuz/chromium` in `BR_DIR` (default /tmp/br).
- Automated: `tests/g6-frontend.test.js` (18 tests) and `tests/g6-turnaround-staffing.test.js` (7). The full suite result is at the end of this file.

## Not done, and not verified
- **Still generated:** FE-OPS-020 Dependency map, FE-OPS-021 API reference, FE-OPS-022 Database migrations, FE-OPS-027 Diagnostic bundle, FE-SEC-004 Scans, FE-SEC-020 Where alerts go, FE-SEC-021 Security incident runbook, FE-SEC-022 Risk heat map.
- **Not exercised in the browser:** Model drift (no model exists in the seeded data), template "see how one reads", the certificate check against a real server, notifications "Plan a message",
  the case release button (no case is ready in the seed), the backup and restore success paths (no backup folder), Sessions "End these sessions now".
- Not checked: Swahili strings (all new text is English), a phone-sized layout, a screen reader, colour contrast beyond the existing tokens.
- Retirement marks on API routes are held in memory and lost on restart (stated on the page). The on-time share of review turnaround uses the tier an exam has now.
- The two new features were not judged against a real caseload or a real roster.

## Final test result
Full suite: 653 tests. In one parallel run (concurrency 4) with a browser and a dev server also running, the timing-sensitive micro-benchmark test
(PRO-B7-PERF-001) failed once; it passes on its own, and the earlier full run, before the last two small changes, passed 646 of 646. The last full run's summary line is quoted in the reply.
