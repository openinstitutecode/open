# BATCH 5 — Deployment Runbook

## 0. Before you start
- PostgreSQL 14+ backup taken and **verified** (`node scripts/backup.js`, then `verifyBackup`; keep the evidence volume backup with it).
- Run `npm test` and `npm run test:pg` against a staging PostgreSQL. The PostgreSQL path of migration 006 (trigger function, catalog queries) was **not** executed in the build environment.
- Decide the two opt-in governance switches (default off): `PROCTOR_REQUIRE_COI=1`, `PROCTOR_REQUIRE_CLOSURE_CHECKLIST=1`. Turn them on only after reviewers know to declare conflicts and tick the checklist; before that a decision never fails for these reasons.

## 1. New configuration (all optional; defaults shown)
| Variable | Default | Meaning |
|---|---|---|
| `PROCTOR_REQUEST_TIMEOUT_MS` / `PROCTOR_EVIDENCE_TIMEOUT_MS` | 30000 / 60000 | request budget (504 on overrun) |
| `PROCTOR_RESPONSE_VALIDATION` | `monitor` | `off`, `monitor` (record), `enforce` (500 on contract violation) |
| `PROCTOR_MAX_JSON_DEPTH` / `PROCTOR_MAX_JSON_NODES` | 12 / 20000 | body complexity |
| `PROCTOR_UPLOAD_MAX_CHUNKS` / `PROCTOR_UPLOAD_MAX_BYTES` | 4000 / 536870912 | per evidence item |
| `PROCTOR_DRAIN_TIMEOUT_MS` | 20000 | wait for in-flight requests on SIGTERM |
| `PROCTOR_MEMORY_LIMIT_MB` | 1024 | readiness fails above this RSS |
| `PROCTOR_QUEUE_MAX_QUEUED` | 5000 | job queue backpressure |
| `PROCTOR_API_VERSIONS` | `1` | comma list of supported API versions |
| `PROCTOR_ROUTE_LIMITS` | `{}` | JSON overrides of per-route limits |
| `PROCTOR_DEPRECATED_ROUTES` | `{}` | JSON `{ "GET /path": { since, sunset, successor } }` |
| `PROCTOR_BACKUP_DIR` / `PROCTOR_BACKUP_MAX_AGE_HOURS` | unset / 26 | where `backup.verify` looks; freshness limit. **Unset ⇒ the job reports failure and alerts operators** |
| `PROCTOR_REVIEW_SLA_DAYS` | 5 | review deadline for open cases |
| `PROCTOR_SLOW_QUERY_MS` | 200 | slow-query threshold |
| `PROCTOR_REQUIRE_COI`, `PROCTOR_REQUIRE_CLOSURE_CHECKLIST` | off | governance enforcement |
| `PROCTOR_CORS_ORIGINS` | (Batch 4) | now an exact allow-list; `*` is rejected |

In production the process **refuses to start** if: `DATABASE_URL` is missing, secrets look like placeholders/low entropy, the public URL is localhost, HTTPS or the PIA gate is disabled, or the evidence directory is under `/tmp` (SVC-005/011). `GET /v1/admin/config-check` shows the same verdict (and warnings) for a running instance.

## 2. Release steps
1. Stop accepting traffic gradually (load balancer drain). The old process on SIGTERM now drains in-flight requests (up to `PROCTOR_DRAIN_TIMEOUT_MS`) and releases its job leases.
2. `GET /v1/admin/db/preflight` on the new build (or `PROCTOR_AUTO_MIGRATE=0` and run `node scripts/migrate.js` after reviewing): migration numbering, rollbacks and destructive statements are checked.
3. Apply migration 006 (`PROCTOR_AUTO_MIGRATE=1` on first start, or `node scripts/migrate.js`). It only adds tables, one function and one trigger.
4. Start the new version. Startup order: configuration gate → inventory sync → default schedules and notification templates → unit ordering check → listen → scheduler.
5. Smoke test (below). Put the instance in the load balancer only when `/readyz` is 200 (use `/livez` for the restart probe, `/readyz` for traffic).

## 3. Smoke test after deployment
```
curl -fs $BASE/readyz && curl -fs $BASE/livez
# with an admin token (MFA claim):
GET /v1/admin/services/compatibility      → compatible: true
GET /v1/admin/services/consistency        → ok: true (ownership notices are expected until set)
GET /v1/admin/db/drift                    → ok: true
GET /v1/admin/dependencies                → no mandatory dependency "down"
GET /v1/admin/job-schedules               → retention, evidence-reconcile, notification-retry, session-cleanup, backup-verify
PUT /v1/admin/services/<unit>/ownership   → set an owner and escalation for every unit
```
Then submit a synthetic exam session and check `GET /v1/admin/events/lag` shows `ok`.

## 4. Operator tasks that are not automatic
- **Schedule backups** (cron/systemd running `scripts/backup.js`); the system only verifies them (`backup-verify` job) and alerts if none is found or it is older than the limit.
- Configure SMTP/SMS/contacts/pager; unconfigured channels make notifications fail visibly (`no_channel`).
- Set service owners and escalation contacts.
- Terminate TLS in front of the process (`PROCTOR_REQUIRE_HTTPS=1`).

## 5. Rollback
1. Drain and stop the new version. Start the previous version: it ignores the new tables.
2. If the previous version must also run against a schema without Batch 5: `migrations/006_batch5.down.sql` (drops the trigger, function and all `b5_*` tables). **This deletes jobs, events, notification history, decision versions, model registry and thresholds**; export them first if they matter.
3. Re-run the smoke test of the previous version.
A recovery drill for this procedure has **not** been performed.

## 6. Failed migration
Migrations run in a transaction on PostgreSQL; a failure leaves the schema unchanged and the process refuses to start. Fix the cause, re-run. If a partial state is suspected, `GET /v1/admin/db/drift` lists missing/unexpected tables and columns.
