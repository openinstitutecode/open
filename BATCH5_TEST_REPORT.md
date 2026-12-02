# BATCH 5 — Test Report

## Environment and commands
- Node v22.22.2, SQLite (built-in `node:sqlite`) for the suite; **no PostgreSQL** available, so `npm run test:pg` was not run.
- `npm test` — `node --test --experimental-sqlite --no-warnings tests/*.test.js`
- `npm run test:e2e` — real HTTP server harness.
- Register: `B5_TESTS_PASSED=1 npm run register:b5` (only after a passing run); `npm run docs:b5`.

## Baseline and result (PRO-B5-QA-001, QA-030)
| | Tests | Pass | Fail | Time |
|---|---|---|---|---|
| Batch 4 as delivered | 125 | 125 | 0 | ~27 s |
| Batch 5 final | 166 | 166 | 0 | ~49 s |
| End-to-end | 5 | 5 | 0 | — |

41 tests added in 8 files: `batch5-svc` (7), `batch5-api` (10), `batch5-jobs` (4), `batch5-events` (5), `batch5-notifications` (4), `batch5-data` (4), `batch5-governance` (6), `batch5-register` (1). All 125 Batch 4 tests still pass; the register generator still reports 282 Batch 4 features (208 built, 72 black box, 2 partial, 0 unbuilt) — unchanged.

## Regression comparison: one Batch 4 test was edited
`tests/batch3-governance-qa.test.js` (PRO-SEC-020 self-test) samples a fraction of routes; with 85 more routes, the simulated clock advanced past the candidate token's lifetime and later probes got 401 instead of 403. The sample was changed from every 6th to every 8th route (the original sample size is preserved). The new routes are covered by `batch5-governance`'s sweep. No other Batch 4 test was modified.

## What the Batch 5 tests prove (by group)
- **SVC**: owner survives re-sync; readiness fails on database/volume failure while liveness stays up; drain refuses new work and bounds in-flight wait; hooks run despite failure/hang; circuits open, skip, recover; pools reject with 503; invalid/production-unsafe configuration refused; version/migration mismatches reported; graph acyclic, ordering stops at a missing mandatory dependency.
- **API**: correlation/trace/envelope; path/query/pagination/complexity; idempotent replay, reuse, retry after failure; route and identity limits; timeout and deadline clamping; upload limits; CORS; inventory/permission/OpenAPI coverage of all routes; deprecation headers/telemetry/410; abuse signal; response-contract monitor/enforce.
- **JOB**: priority, per-type concurrency, prerequisites, capacity; backoff, DLQ, timeout/abort, progress, audit, once-only side effects across a retry; lease reaping, shutdown release, cooperative cancel, replay with second approver, stuck detection; schedules once per slot under concurrent ticks; reconciliation, session cleanup that never overwrites a final state, retention, backup verification (tamper and staleness).
- **EVT**: atomic publish/rollback, schema/producer/signature checks, per-partition order, retry/poison without blocking, duplicate suppression, clearance enforcement at publish and delivery, replay, lag, retention, evolution/upcasting, reconciliation and repair.
- **NOT**: immutable versions, localisation (sw/en, EAT), redaction, dedupe, consent, fallback, retry to dead, receipts (signed), scheduling/cancel, event-driven receipts and operator alerts.
- **DB/SES/INC/AIM**: preflight, drift, slow-query privacy, FK/duplicate indexes, orphans, contradictions, capacity growth; trigger rejects illegal transitions; reconciliation; intervention history; COI/checklist/closure/versioning/reopening/reversals/deadlines; model approval/deploy/rollback, thresholds, kill switch.
- **Real process smoke**: `PROCTOR_ALLOW_SQLITE=1 node src/index.js` booted, `/readyz` 200, `/livez` 200, error carried the supplied correlation id and a trace id, SIGTERM printed `drained: true` and `release-job-leases:ok` (a SQLite dev mode was added to `src/index.js` for this; it is refused when `NODE_ENV=production`).

## Failure classification (QA-032 not built; classified manually)
Code defects found and fixed: 5 (see `BATCH5_GAP_AUDIT.md`). Test-design mistakes fixed during development: expired tokens after clock advances, queue state leaking between assertions. Environment limitations: no PostgreSQL, no real browser/camera/provider.

## Not measured
**Performance and concurrency were not measured.** No load, soak, media, AI-capacity or dashboard test was run in Batch 5, and no supported number of concurrent candidates is claimed. The slow-query statistics and capacity sampler exist to collect that data in a real environment.
