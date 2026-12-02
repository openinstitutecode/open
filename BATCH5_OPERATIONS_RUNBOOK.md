# BATCH 5 — Operations Runbook

Documentation only; none of these procedures has been rehearsed in a production-like environment. All endpoints need an administrator token with MFA.

| Symptom | Where it shows | What to do |
|---|---|---|
| `/readyz` is 503 | body lists reasons: `draining`, `database: …`, `evidence volume not writable`, `pending migrations`, `memory limit exceeded` | Fix the named dependency. A draining instance is shutting down — expected. Do not restart for a database outage; `/livez` stays 200 on purpose |
| Job in the **dead-letter queue** | ops alert `job_dead`; `GET /v1/admin/jobs/dead-letter` | Read `lastError` and the attempt log (`/jobs/:jid`). Fix the cause, then `POST /jobs/:jid/replay` with a reason. Retention replays need a **second administrator** to approve (`/job-replays/:rid/approve`) |
| **Stuck job** | ops alert `job_stuck`; `/jobs/stuck` | `running_too_long`: the lease will expire and the job is requeued; if the handler is hung repeatedly it ends dead. `waiting_too_long`: check `/jobs/capacity` and worker health |
| Queue full (503 `queue_full`) | producers see 503 + Retry-After | Look at `/jobs/capacity`; find the type filling the queue; fix the consumer or raise `PROCTOR_QUEUE_MAX_QUEUED` deliberately |
| **Event consumer lagging / poison event** | ops alerts `event_consumer_lag`, `event_poison`; `/events/lag`, `/events/dead` | Dead events do not block later ones. Fix the consumer, then `POST /events/:eid/replay` (reason required, audited) |
| Candidate did not receive a receipt | `GET /v1/admin/notifications/:nid` history | `no_channel`: configure SMTP/SMS/contacts. `invalid_recipient`: bad address — permanent. `dead`: provider failing; alert `notification_failed` |
| **Optional provider circuit open** | `/optional-dependencies` shows `open` | Fix the provider; the circuit probes again after 30 s. Other channels continue. SMS fallback only happens for essential messages with consent |
| A background job keeps failing | `/isolation` shows `quarantined` | It is paused for 60 s per cycle after repeated failure; fix, then `POST /isolation/:name/release` |
| **Schema drift** | `/db/drift` | Someone changed the schema outside a migration: revert it or write a migration |
| Orphans / contradictions | `POST /db/orphans`, `POST /db/consistency`, `POST /sessions/reconcile` | Detection only. Stale uploads: candidate must re-upload or staff closes the case. Submitted session without submission record: investigate before touching anything |
| "illegal session transition" error | logs / 409 | A code path tried an impossible state change (e.g. reopening a submitted session). Do not edit the rules table to silence it; find the caller |
| False-positive AI alerts | `/ai/kill-switches` | `PUT /ai/kill-switches/<detector|all>` with a reason disables that capability; exams and invigilation continue. Re-enable with a reason |
| Model regression | `/models` | `POST /model-workflows/:wf/rollback` restores the previous approved model; the bad one is retired |
| Review deadlines | ops alerts `review_deadline_approaching|missed` | Reassign or decide; `POST /incidents/deadlines/scan` re-checks on demand |
| Shutdown | log line `shutdown: {drained, remaining, cleanup}` | `drained:false` means requests were cut after the drain timeout; check long-running requests |
| Storage growth | `POST /db/capacity`, `GET /db/capacity/growth` | `daysUntilVolumeFull` appears when the platform reports free space; plan capacity from it, not from a guess |

## Routine
- Daily: `/dependencies`, `/jobs/capacity`, `/events/lag`, unresolved ops alerts.
- Weekly: `/services/consistency`, `/db/drift`, `/db/orphans`, `/db/consistency`, `/api/deprecations` usage before removing an endpoint.
- After any incident: record owner/escalation changes via `PUT /services/:id/ownership`.
