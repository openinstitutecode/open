# Operations

## Daily
- `/app/admin.html` → **Operations**: open operational alerts (storage, jobs, portal sync, key refresh), production-readiness checks, sync state. No open alerts is the goal; alerts also go to `PROCTOR_OPS_EMAIL` and the pager URL.
- Outbox: failed webhooks/e-mails retry with backoff and become `dead` after repeated failure (an alert is raised). Fix the endpoint, then re-queue.

## Backups and restore drills
- Evidence files are encrypted at rest. `npm run backup -- <dir>` copies them with a sha256 manifest; `npm run restore -- <dir> <target> [--force]` verifies the manifest before restoring and refuses a tampered backup. Tested, including loss of the whole evidence volume (`tests/batch4-ops.test.js`).
- Database: `scripts/backup.sh <dir>` runs `pg_dump` and the evidence backup. **This script has not been run**: no PostgreSQL in the build environment. Rehearse backup and restore on a copy before the first exam, and again every term.
- Keep **master keys separate** from backups. A backup without keys is unreadable; a backup with keys is a data-protection risk.
- **Deletion and backups.** Deleting evidence overwrites and removes the files and destroys its data key in the live database, and a signed certificate is stored (`GET /v1/evidence/:id/deletion-certificate`). Backups made *before* deletion still contain that key. Set backup retention no longer than your evidence retention window, and expire old backups.
- After any restore, run the storage reconciliation (Operations tab or `GET /v1/admin/storage-reconciliation`): it lists database rows with missing files and files with no row.

## Keys
`PROCTOR_KEY_PROVIDER=env` (default), `file` (`PROCTOR_KEY_FILE`, must be mode 0600) or `vault` (`VAULT_ADDR`, `PROCTOR_VAULT_PATH`, `VAULT_TOKEN`/`VAULT_TOKEN_FILE`, KV v2 holding `{keys:{id:base64-32-bytes}, active:id}`). Rotate by adding a key, switching `active`, then `POST /v1/admin/keys/rewrap` (re-wraps data keys in batches; repeat until `remaining` is 0; `GET /v1/admin/keys/usage` shows which key wraps what). Keep the old key until usage shows none.

## Capacity and cost
`/app/admin.html` → **Costs** shows evidence/ingress/inference per exam from what the service can measure. Media routed through an external video server is not visible to it: pass `externalMediaGbByExam` to the cost report from your provider's invoice.

## Incident cheat-sheet
| Symptom | First look |
|---|---|
| Candidates cannot start | Operations → readiness; policy errors are listed with the exact setting |
| Staff get 401 | `GET /v1/admin/oidc` (keys loaded? refreshed?) |
| No notices arriving | Outbox rows for `channel:` targets; SMTP URL; portal contact endpoint |
| Video not showing | Candidate camera permission; TURN servers (`PROCTOR_ICE_SERVERS`); stream state in the console |

## Batch 7 operations

Admin endpoints live under `/v1/admin/b7/`. Useful first calls after deploying: `GET .../db/migrations` (migrations on disk vs applied), `GET .../security/keys` (key controls), `GET .../auth/object-level` and `.../security/injection-scan` (reading aids for a reviewer), `GET .../slos` (error budgets), `GET .../metrics` (Prometheus text; scrape with a service token that holds `ops.manage`), `GET .../oncall` (who is on call per unit and the next 14 days of gaps).

- **Alerts.** `POST .../escalation/tick` walks open alerts and sends each due level through the outbox; run it from the scheduler every minute. Acknowledge with `POST .../escalation/alerts/:id/acknowledge`.
- **Runbooks.** `POST .../runbooks` or import the Markdown runbook; start a tracked run with `POST .../runbooks/:code/runs`. `GET .../dr-runbook` produces the disaster-recovery runbook from the declared units and checks it against your RTO/RPO (`?rto=240&rpo=60&backupInterval=1440`).
- **Backups.** `POST .../backups/encrypted/schedule` registers a recurring encrypted logical export (needs `PROCTOR_BACKUP_DIR`; set `PROCTOR_BACKUP_KEY` so the key is not derived from the evidence key). It complements, not replaces, `pg_dump`.
- **Releases.** Record each deployment with `POST .../releases`; `GET .../releases/rollback-plan?to=1.2.0` lists what a rollback would undo and what it would lose.
- **Support console.** Open `/app/support.html` with a support token. Every session view asks for a reason and is written to the audit log; support sees a limited view (no risk scores, cases, evidence or policy).
