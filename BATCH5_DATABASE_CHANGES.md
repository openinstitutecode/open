# BATCH 5 — Database Changes

One migration, **`migrations/006_batch5.sql`** (rollback: `006_batch5.down.sql`). Purely additive: no Batch 4 table or column is altered. The only change that touches Batch 4 data paths is a trigger on `proctoring_sessions.state` (below). PostgreSQL and SQLite (tests) are both supported; the PostgreSQL function/trigger has an equivalent SQLite trigger written as `--@sqlite` lines. **The PostgreSQL variant was not executed in this environment (no PostgreSQL available)**; run `npm run test:pg` against a real instance before production.

## Tables (35)

| Table | Columns | Purpose / feature |
|---|---|---|
| `b5_service_inventory` | id, name, version, responsibilities, dependencies, owner, escalation, updated_by, updated_at | SVC-001/016 |
| `b5_dependency_events` | id, dependency, kind, detail, at | SVC-007/009/017 |
| `b5_idempotency_keys` | scope, key, request_hash, state, status, response, created_at | API-013 |
| `b5_api_contract_violations` | id, route, status, problems, at | API-003 |
| `b5_api_deprecation_usage` | route, day, hits, last_seen_at | API-019 |
| `b5_api_abuse_signals` | id, subject, kind, count, detail, created_at | API-020 |
| `b5_upload_usage` | evidence_id, chunks, bytes, updated_at | API-009 |
| `b5_jobs` | id, type, payload, priority, status, attempts, max_attempts, run_after, lease_owner, lease_until, cancel_requested, idempotency_key, depends_on, progress, progress_note, result, last_error, created_by, created_at, started_at, finished_at, updated_at | JOB-001… |
| `b5_job_attempts` | id, job_id, attempt, worker, started_at, ended_at, outcome, error | JOB-014 |
| `b5_job_effects` | job_key, effect_key, at | JOB-003 |
| `b5_job_schedules` | name, job_type, every_ms, payload, enabled, last_enqueued_at, next_run_at, updated_by, updated_at | JOB-002 |
| `b5_job_replays` | id, job_id, requested_by, approved_by, reason, at | JOB-012 |
| `b5_events` | id, type, schema_version, partition_key, seq, producer, correlation_id, source, payload, sensitivity, occurred_at, created_at | EVT-002 |
| `b5_event_consumers` | name, event_types, max_sensitivity, enabled, updated_at | EVT-018 |
| `b5_event_deliveries` | event_id, consumer, partition_key, seq, status, attempts, next_attempt_at, last_error, delivered_at, started_at | EVT-004/007/009/011 |
| `b5_event_inbox` | consumer, event_id, processed_at | EVT-003 |
| `b5_event_replays` | id, event_id, consumer, requested_by, reason, at | EVT-010 |
| `b5_notification_templates` | code, version, locale, purpose, subject, body, channels, status, created_by, created_at | NOT-001/002 |
| `b5_notifications` | id, dedupe_key, template_code, template_version, locale, recipient_ref, recipient_kind, purpose, channel, channels_tried, status, attempts, next_attempt_at, send_at, subject, body, consent, provider_ref, last_error, created_at, updated_at | NOT-004 |
| `b5_notification_events` | id, notification_id, status, detail, at | NOT-009 |
| `b5_capacity_samples` | id, at, tables, evidence_bytes, pool | DB-023 |
| `b5_check_runs` | id, kind, ok, findings, run_by, at | DB-017/019, SES-021 |
| `b5_session_transition_rules` | from_state, to_state | SES-001 |
| `b5_session_transitions` | id, session_id, from_state, to_state, at | SES-018 |
| `b5_decisions` | id, incident_id, version, finding, consequence, rationale, decided_by, supersedes, change_reason, created_at | INC-016/017 |
| `b5_coi_declarations` | id, incident_id, reviewer, has_conflict, detail, at | INC-008 |
| `b5_case_checklist` | incident_id, step, done_by, done_at, note | INC-024 |
| `b5_case_reopenings` | id, incident_id, reopened_by, authority_ref, reason, prior_status, at | INC-018 |
| `b5_review_escalations` | incident_id, stage, due_at, escalated_at | INC-021 |
| `b5_models` | id, name, version, provenance, status, created_by, created_at | AIM-001 |
| `b5_model_approvals` | id, model_id, requested_by, approved_by, decision, reason, at | AIM-004 |
| `b5_model_pins` | workflow, model_id, pinned_by, pinned_at | AIM-002 |
| `b5_model_deployments` | id, workflow, model_id, previous_model_id, action, by, reason, at | AIM-004/005 |
| `b5_threshold_versions` | id, rule_ref, version, value, proposed_by, approved_by, status, reason, created_at | AIM-014 |
| `b5_ai_kill_switches` | capability, disabled, reason, changed_by, changed_at | AIM-028 |

## Indexes

- `idx_b5_dep_events` on `b5_dependency_events` (dependency, at)
- `idx_b5_jobs_claim` on `b5_jobs` (status, priority, run_after)
- `idx_b5_jobs_type` on `b5_jobs` (type, status)
- `idx_b5_job_attempts` on `b5_job_attempts` (job_id, attempt)
- `idx_b5_events_type` on `b5_events` (type, created_at)
- `idx_b5_deliveries_due` on `b5_event_deliveries` (status, next_attempt_at)
- `idx_b5_notifications_due` on `b5_notifications` (status, next_attempt_at)
- `idx_b5_notification_events` on `b5_notification_events` (notification_id, at)
- `idx_b5_session_transitions` on `b5_session_transitions` (session_id, at)

## Trigger on a Batch 4 table — `b5_session_state_guard` (PRO-B5-SES-001, SES-018)

Before every update of `proctoring_sessions.state` that changes the value: the pair (old, new) must exist in `b5_session_transition_rules` (34 rows, seeded from the transitions the Batch 4 test suite actually performs plus the documented administrative ones) or the update is rejected (`illegal session transition`); legal changes are appended to `b5_session_transitions`. All 125 Batch 4 tests pass with the trigger in place.

**Deployment note:** the transition log starts at deployment; older sessions have no history, and a trigger-rejected update surfaces as an error to the caller — if a future flow needs a new transition, add it to the rules table in a migration.

## Rollback

`006_batch5.down.sql` drops the trigger, function and all tables in dependency order. Data in the new tables (jobs, events, notifications, decisions) is lost by a rollback; Batch 4 data is untouched.

## Compatibility with an older application version running at the same time

Old code ignores the new tables. It would also be unaffected by the trigger **unless** it performs a transition that is not in the rules table (none exist in the Batch 4 code paths exercised by its tests).
