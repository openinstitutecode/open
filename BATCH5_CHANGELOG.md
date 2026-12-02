# BATCH 5 — Changelog

## Added
- 115 feature services in `src/services/b5` (SVC 18, API 20, JOB 22, EVT 18, NOT 13, DB 7, SES 4, INC 7, AIM 6 — AIM-002 partial).
- Migration `006_batch5` (35 tables, one function, one trigger on `proctoring_sessions`) and its rollback.
- 85 routes (`src/api/routes-b5.js`): probes `/livez` `/readyz`, admin and governance endpoints, signed notification-receipt webhook.
- Request context (`src/kernel/reqctx.js`), service manifest (`src/lib/service-manifest.js`).
- Scheduler entries for the job worker, schedules, leases, stuck detection, events, notifications, deadlines, capacity, idempotency pruning.
- Tooling: `scripts/gen-register-b5.js`, `scripts/b5-mapping.js`, `scripts/gen-docs-b5.js`; `npm run register:b5`, `npm run docs:b5`.
- Catalogue saved as `docs/BATCH5_CATALOGUE.md`; register `BATCH5_FEATURE_REGISTER.{csv,md,json}`; 13 deliverable documents.
- 41 tests in 8 files.
- New permissions: `jobs.manage`, `jobs.replay`, `events.manage`, `events.replay`, `notifications.manage`, `models.manage`, `models.approve`, `sessions.reconcile`, `incident.govern`, `incident.coi`, `incident.reopen`.

## Changed (Batch 4 files)
- `src/api/server.js` — request pipeline (correlation, trace, CORS, drain, pools, version, validation, limits, timeout, idempotency, contract, envelope, abuse). Behaviour for valid requests is unchanged; error bodies gain `status` and `correlationId`.
- `src/api/routes.js` — registers the new routes; `Idempotency-Key` on `POST /v1/live/submit` and `POST /v1/exams/:examId/enter`; upload limits on both evidence PUT routes.
- `src/index.js` — startup gate and ordering before listening, graceful shutdown; dev-only SQLite mode (`PROCTOR_ALLOW_SQLITE=1`, refused in production).
- `src/jobs/scheduler.js` — per-job failure isolation; the retention interval was replaced by the durable `retention.sweep` job.
- `src/kernel/db.js` — `poolStats()`, generic stripping of PostgreSQL-only triggers for SQLite. `src/kernel/define.js` — accepts `PRO-B5-…` codes.
- `src/services/security/PRO-SEC-009` (config) — `b5` section; `PRO-SEC-001` (RBAC) — new permissions.
- `src/services/session/PRO-SES-012` (submission), `incidents/PRO-RUL-006` (case creation), `evidence/PRO-EVD-006` (seal) — publish events inside their transactions.
- `PRO-RUL-008`, `PRO-RUL-011` — optional conflict/closure checks and decision versioning. `PRO-AI-017` — kill-switch check. `PRO-INTG-010` — trace headers on outbound webhooks.
- `scripts/gen-register.js` — ignores `PRO-B5-…` references and excludes Batch 5 services from the Batch 4 count (still 282/277).
- `tests/batch3-governance-qa.test.js` — route sample size (see test report).

## Behaviour changes to be aware of
- A session's state can now only change along `b5_session_transition_rules`.
- Query-parameter errors on routes with declared query rules are 400 (after authentication).
- Unsupported `x-proctor-api-version`, malformed ids, oversized/over-nested bodies and non-octet-stream chunks are rejected.
- Retention runs through the job queue (hourly schedule `retention`, can be disabled/edited by administrators).

## Removed
Nothing.
