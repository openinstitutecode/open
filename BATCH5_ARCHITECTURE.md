# BATCH 5 — Architecture

## Decision: modular monolith with declared service units, not separately deployed microservices
Rule 8 allows independent services only where justified. The audit found no justification yet: all proctoring state is in one PostgreSQL database, the transactional guarantees added here (outbox, idempotent finalisation, state-machine trigger) depend on that, and the Batch 4 deployment is one Node process. Splitting would add network failure modes without a measured scaling need (PERF-013/014 were not measured).

"Dedicated service per feature" is met as in Batch 4: **one service module per catalogue code** (`src/services/b5/PRO-B5-XXX-NNN.name.js`, registered under its code and a unique key, constructed by the kernel loader, independently testable and independently disable-able). That is a code-level service, **not** a separate process. `src/lib/service-manifest.js` also declares nine logical **units** (database, evidence-store, proctor-api, evidence-service, media-signalling, ai-intake, integration-gateway, job-worker, notification-service) with mandatory/optional dependencies. Each unit maps to code areas so a unit can later be split out; `GET /v1/admin/services/graph`, `/compatibility`, `/consistency` and `/startup-plan` expose and check that declaration, and `PRO-B5-SVC-018` fails when a service belongs to no unit.

```
                    ┌────────────── proctor-api (HTTP) ───────────────┐
 request ─► CORS ─► drain ─► concurrency pool ─► [route match] ─► version/deprecation ─► path check ─► route rate limit
          ─► body size ─► JSON complexity ─► authentication ─► identity rate limit ─► query check ─► contract check
          ─► idempotency ─► handler ─(timeout)─► response-contract check ─► error envelope ─► abuse detection
```
Every step is a feature service and is skipped if that service is not loaded.

## Durable jobs (`b5_jobs`)
`enqueue` → capacity check (503 `queue_full`) → priority → row. Worker pass: claim by priority/due time with a compare-and-swap, per-type concurrency, prerequisites (`blocked` if one died). Handler gets `{progress, cancelled, renew, once(effectKey), signal}`; a timeout aborts its signal and its late result is discarded. Failure → bounded exponential backoff with deterministic jitter → dead-letter queue (operator alert + `job.dead` event). Crashed workers: leases expire → requeued (or dead after the attempt budget); clean shutdown releases leases without consuming an attempt. Replay of dead jobs needs `jobs.replay` and a reason; irreversible types (retention) need a second approver. Schedules are rows (`b5_job_schedules`); each slot is enqueued once because the idempotency key contains the slot.

## Event bus (`b5_events`, `b5_event_deliveries`, `b5_event_inbox`)
`publish` is called **inside the transaction that changes state** (submission, evidence seal, incident creation, job death) so event and change commit together. A delivery row exists per authorised consumer (type subscription AND clearance ≥ sensitivity). Dispatch: per-partition order (`seq`), handler effects + inbox record + `delivered` in one transaction (so a failing handler leaves no partial effect and a duplicate delivery does nothing), bounded retries, permanent failure → `dead` for that consumer only without blocking later events, lag and metrics endpoints, replay with reason + audit, retention (30 d delivered / 180 d dead), schema evolution through upcasters. Consumer in use today: `notification-service` (receipt to the candidate on `session.submitted`, operator message on `job.dead`).

## Notifications
Immutable template versions (en/sw), purposes with consent rules, locale-aware East Africa Time, redaction of e-mail/phone/tokens/forbidden variables, dedupe key (template, recipient, scope), channel selection against what is configured, send through the existing delivery channels behind an optional-provider circuit, fallback only to channels the purpose and consent allow, retry with backoff, receipts via a signed webhook, full status history.

## Session lifecycle
`b5_session_state_guard` trigger enforces `b5_session_transition_rules` on every state update and logs every change; reconciliation, history and intervention views read the trigger log and the tamper-evident audit chain.

## Incident governance
Conflict declarations (enforced when `PROCTOR_REQUIRE_COI=1`), fairness checklist and closure validation (enforced when `PROCTOR_REQUIRE_CLOSURE_CHECKLIST=1`), versioned decisions written by the Batch 4 decision service, reopening under named authority, review-deadline escalation. Both enforcement flags default **off** so existing deployments are unaffected until they opt in.

## Model operations
Registry (hash + provenance), separate approver, deploy to a named workflow (pin), rollback to the previously approved model, versioned thresholds with a second approver, kill switch per detector or `all` (wired into the AI intake: a disabled detector queues nothing; exams are unaffected). AI output remains advisory.

## Limits of the design
Single process: the in-memory pieces (rate-limit buckets, circuits, slow-query statistics, failure isolation) are per instance; job queue, events, notifications and idempotency keys are in the database and safe with several instances. Event delivery claims use a time-based claim, adequate for the tested single-instance case; multi-instance contention was not load-tested.
