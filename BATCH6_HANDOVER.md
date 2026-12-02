# Batch 6 handover

Batch 6 built **105** features, each with its own service in `src/services/b6/` (code `PRO-B6-<AREA>-<NNN>` implements catalogue code `PRO-B5-<AREA>-<NNN>`). **94 are 🟩 GREEN** (a passing test in `tests/batch6-*.test.js` names them) and **11 are ⬛ BLACK** (fully built, but part of what they claim could not be run here: no browser, no PostgreSQL server, no GPU, no real devices, no network).

Whole catalogue after Batch 6 (589 rows): 🟩 299 · ⬛ 11 · 🟨 128 · ⬜ 151. Registers: `BATCH6_FEATURE_REGISTER.html` (coloured boxes), `.md`, `.csv`, `.json`. Regenerate with `B6_TESTS_PASSED=1 node --experimental-sqlite scripts/gen-register-b6.js` after the suite passes.

The suite is **223 tests, all passing** (166 from Batches 1-5 plus 57 new). Three earlier tests were changed because Batch 6 legitimately changed behaviour: the penetration self-test sampling (route count grew), the media sweep (rooms now close at session closure), and the default-schedule count/list (five new default schedules) — nothing was loosened.

## What changed in existing files (the wiring)

- `src/api/server.js`: after authentication → token revocation check and authentication-anomaly recording; after the permission check → `stepUp` routes; before the resource slot → load shedding; per request → API latency record.
- `src/services/security/PRO-ID-001`: the principal now carries `jti`, `iat`, `exp`, `mfaAt`; HS256 verification also accepts staged rotation secrets. `PRO-INTG-010` webhook verification likewise.
- `PRO-SEC-001` rbac: new permissions on `admin` (`hardening.manage`, `breakglass.approve`, `security.manage`, `release.manage`, `recovery.manage`, `perf.run`, `qa.verify`, `datasets.manage`, `risk.manage`, `notices.manage`, `diag.export`, `backup.access`); `hasPermission` also honours active break-glass grants.
- Evidence: `PRO-EVD-006` seal → quarantine screening; `PRO-EVD-004` read refuses held items.
- Session: `PRO-SES-014` closure → stream teardown; `PRO-SES-011` interruption → notice; `PRO-SES-002` new entry (not resume) refused during a maintenance window that blocks new sessions.
- Live: `PRO-LIVE-009` assignment → notice; media room open → capacity admission + reconnect pacing (only after a reported failure).
- Incidents: `PRO-RUL-012` appeals → duplicate detection and status notices.
- AI: `PRO-AI-017` job runner → inference metrics. Notifications: new `staff` purpose `staff_assignment` + template `invigilator_assigned`; dispatch records cost.
- `PRO-B5-JOB-002` five new default schedules (media-cleanup, resource-sample, evidence-abuse-scan, latency-rollup, tls-check). `src/index.js`: secret files resolved at start-up, database wrapper (set `PROCTOR_DB_RETRY=0` to disable).
- `deploy/Dockerfile` hardened (non-root, health check, no `|| true`, no install scripts, only needed folders copied); `migrations/007_batch6.sql` (+ `.down.sql`), 47 new tables, additive only.

## ⬛ Black items: exactly what is untested, and what turns each green

- **DB-009 Query timeout enforcement** (`b6QueryTimeout`) — The caller-side deadline (work is abandoned and recorded) is tested on SQLite. The PostgreSQL path that also sets SET LOCAL statement_timeout so the server cancels the statement was NOT run against a PostgreSQL server.
- **AIM-011 CPU/GPU resource monitoring** (`b6ResourceMonitor`) — CPU, memory and event-loop sampling is tested. GPU figures come from the nvidia-smi command and were NOT run on a machine with a GPU; without one the service reports gpu: null rather than a value.
- **PERF-002 Database connection sizing** (`b6ConnectionSizing`) — The arithmetic and the representative-query timing are tested on an in-memory SQLite database. The query times that drive the recommendation were NOT measured against PostgreSQL, so the pool size printed for a real deployment is a method, not a measurement, until run with DATABASE_URL.
- **PERF-007 Media relay load testing** (`b6MediaLoad`) — This drives the signalling plane (rooms, viewers, offer/answer/ICE messages, capacity admission) at N rooms. It does NOT move media: concurrent video/audio streams through a real TURN/SFU relay were never generated, so no relay capacity figure exists and none is claimed.
- **PERF-010 Database index performance testing** (`b6IndexPerformance`) — Measured on SQLite with representative row counts: it proves an index is used and how much it saves there. PostgreSQL planner behaviour and absolute timings on production hardware were NOT measured.
- **PERF-012 Connection leak testing** (`b6ConnectionLeak`) — Leak behaviour of the transaction wrapper, media rooms and viewers is tested on SQLite. The PostgreSQL pool (idle/total/waiting counts after failing transactions) was NOT observed against a real server, where an unreleased client would show.
- **DEP-007 Database migration orchestration** (`b6MigrationRelease`) — Plan, preflight gating, ordering, recording and rollback are tested on SQLite. The PostgreSQL advisory lock that stops two operators migrating at once was NOT run against a PostgreSQL server.
- **QA-018 Database recovery tests** (`b6QaDatabaseRecovery`) — The outage-handling behaviour and the post-recovery checklist are exercised on SQLite. A real PostgreSQL failover/restore (pg_dump, point-in-time recovery, connection pool replacement) was NOT performed; that needs a PostgreSQL deployment and is run by people and recorded in the drill history.
- **QA-019 Browser workflow tests** (`b6QaBrowserWorkflow`) — The runner (discovery of tests/e2e specs, Playwright availability check, execution, parsing, recording) is tested. The specs themselves, and therefore the candidate and invigilator workflows in a real browser, were NOT executed: this environment has no browser and Playwright is not installed.
- **QA-020 Accessibility tests** (`b6QaAccessibility`) — Structural checks on the HTML source (language, labels, names, alt text, landmarks, live regions, heading order, focus styles). NOT run: assistive technology (screen reader, switch, magnifier), keyboard traversal in a real browser, rendered colour contrast.
- **QA-021 Browser compatibility tests** (`b6QaBrowserMatrix`) — The server-side capability rules are tested against the capability reports each browser family is DOCUMENTED to produce. No real Chrome, Firefox, Safari, Android or iOS device was driven; reports from real devices (run public/proctor-probe.js there) must be added to the matrix before a browser is declared supported.

## Things only a person can do (this environment has no network)

- Generate and commit `package-lock.json` (`npm install --package-lock-only`); until then the CI gate `lockfile` correctly fails (`b6Lockfile`).
- Download vulnerability advisories (npm audit / OSV) and import them with `POST /v1/admin/b6/advisories`; until then the dependency scan says it checked nothing and the `dependency_scan` gate fails.
- Run the performance routes (`/v1/admin/b6/perf/*`) against a PostgreSQL deployment to obtain capacity-grade results; results from the in-memory SQLite runs are labelled *indicative* and the capacity report refuses to call them capacity.
- Install Playwright and write/run `tests/e2e` specs for real-browser workflows (`b6QaBrowserWorkflow` refuses to report a pass when nothing ran); add real device reports to `b6QaBrowserMatrix`.
- Set `PROCTOR_SCANNER_URL` (and `PROCTOR_SCANNER_REQUIRED=1`) to use an external virus scanner; without it only the built-in signature checks run.
- Declare environments (`/v1/admin/b6/environments/declare`), set RPO/RTO (`/v1/admin/b6/objectives/*`), set `PROCTOR_NOTIFICATION_RATES` for cost figures, and run the recovery drills.
