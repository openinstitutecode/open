-- Batch 7: media hardening, integration adapters, database/authentication/security audits, observability, evidence, sessions, incidents, operations and the support console.
-- Additive only: no existing table is altered.

-- MED
CREATE TABLE b7_ice_probes (id TEXT PRIMARY KEY, url TEXT NOT NULL, kind TEXT NOT NULL, ok INTEGER NOT NULL, rtt_ms DOUBLE PRECISION, detail JSONB NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b7_ice_steps (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, stream_kind TEXT NOT NULL, attempt INTEGER NOT NULL, action TEXT NOT NULL, ice_state TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b7_ice_steps ON b7_ice_steps (session_id, stream_kind, at);
CREATE TABLE b7_stream_quality (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, stream_kind TEXT NOT NULL, score DOUBLE PRECISION NOT NULL, level TEXT NOT NULL, detail JSONB NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b7_stream_quality ON b7_stream_quality (session_id, stream_kind, at);
CREATE TABLE b7_quality_state (session_id TEXT NOT NULL, stream_kind TEXT NOT NULL, tier INTEGER NOT NULL, good_streak INTEGER NOT NULL, poor_streak INTEGER NOT NULL, updated_at TIMESTAMPTZ NOT NULL, PRIMARY KEY (session_id, stream_kind));
CREATE TABLE b7_quality_decisions (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, stream_kind TEXT NOT NULL, from_tier INTEGER NOT NULL, to_tier INTEGER NOT NULL, reason TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b7_clock_samples (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, device_id TEXT NOT NULL, offset_ms DOUBLE PRECISION NOT NULL, rtt_ms DOUBLE PRECISION NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b7_clock_samples ON b7_clock_samples (session_id, device_id, at);
CREATE TABLE b7_perm_recovery (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, device_kind TEXT NOT NULL, error_name TEXT NOT NULL, attempts INTEGER NOT NULL, state TEXT NOT NULL CHECK (state IN ('guided','escalated','resolved')), steps JSONB NOT NULL, at TIMESTAMPTZ NOT NULL, resolved_at TIMESTAMPTZ);
CREATE INDEX idx_b7_perm_recovery ON b7_perm_recovery (session_id, device_kind, at);
CREATE TABLE b7_share_losses (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, reason TEXT NOT NULL, started_at TIMESTAMPTZ NOT NULL, ended_at TIMESTAMPTZ, duration_ms INTEGER, resolution TEXT);
CREATE INDEX idx_b7_share_losses ON b7_share_losses (session_id, started_at);
CREATE TABLE b7_network_observations (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, ip TEXT NOT NULL, conn_type TEXT, classification TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b7_net_obs ON b7_network_observations (session_id, at);
CREATE TABLE b7_provider_circuit (provider TEXT PRIMARY KEY, state TEXT NOT NULL CHECK (state IN ('closed','open','half_open')), failures INTEGER NOT NULL, window_start TIMESTAMPTZ NOT NULL, opened_at TIMESTAMPTZ, last_error TEXT, updated_at TIMESTAMPTZ NOT NULL);
CREATE TABLE b7_pairing_attempts (id TEXT PRIMARY KEY, ip TEXT NOT NULL, outcome TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b7_pairing_attempts ON b7_pairing_attempts (ip, at);
CREATE TABLE b7_live_view_decisions (id TEXT PRIMARY KEY, actor TEXT NOT NULL, session_id TEXT NOT NULL, stream_kind TEXT NOT NULL, allowed INTEGER NOT NULL, reason TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b7_capability_diagnostics (id TEXT PRIMARY KEY, session_id TEXT, browser TEXT NOT NULL, version INTEGER, score INTEGER NOT NULL, blockers JSONB NOT NULL, at TIMESTAMPTZ NOT NULL);

-- INT
CREATE TABLE b7_students (student_ref TEXT PRIMARY KEY, status TEXT NOT NULL CHECK (status IN ('active','withdrawn','suspended','graduated')), locale TEXT, display_ref TEXT, source_version TEXT, updated_at TIMESTAMPTZ NOT NULL);
CREATE TABLE b7_schedule_runs (id TEXT PRIMARY KEY, source TEXT NOT NULL, dry_run INTEGER NOT NULL, added INTEGER NOT NULL, changed INTEGER NOT NULL, rejected INTEGER NOT NULL, detail JSONB NOT NULL, actor TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b7_eligibility_checks (id TEXT PRIMARY KEY, exam_id TEXT NOT NULL, student_ref TEXT NOT NULL, eligible INTEGER NOT NULL, source TEXT NOT NULL, reason TEXT, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b7_elig ON b7_eligibility_checks (exam_id, student_ref, at);
CREATE TABLE b7_launch_tickets (id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, exam_id TEXT NOT NULL, student_ref TEXT NOT NULL, return_url TEXT, expires_at TIMESTAMPTZ NOT NULL, redeemed_at TIMESTAMPTZ, created_by TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL);
CREATE TABLE b7_receipt_acks (receipt_code TEXT PRIMARY KEY, portal_ref TEXT NOT NULL, acked_at TIMESTAMPTZ NOT NULL);
CREATE TABLE b7_incident_releases (incident_id TEXT PRIMARY KEY, released_by TEXT NOT NULL, released_at TIMESTAMPTZ NOT NULL, outbox_key TEXT NOT NULL);
CREATE TABLE b7_webhook_nonces (nonce TEXT PRIMARY KEY, received_at TIMESTAMPTZ NOT NULL, expires_at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b7_webhook_nonces ON b7_webhook_nonces (expires_at);
CREATE TABLE b7_contract_versions (name TEXT NOT NULL, version INTEGER NOT NULL, schema JSONB NOT NULL, status TEXT NOT NULL CHECK (status IN ('current','supported','deprecated','retired')), deprecated_at TIMESTAMPTZ, sunset_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL, PRIMARY KEY (name, version));

-- DB / AUT / AIM
CREATE TABLE b7_pool_samples (id TEXT PRIMARY KEY, total INTEGER NOT NULL, idle INTEGER NOT NULL, waiting INTEGER NOT NULL, max_size INTEGER NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b7_pool_samples ON b7_pool_samples (at);
CREATE TABLE b7_jwks_snapshots (id TEXT PRIMARY KEY, issuer TEXT NOT NULL, kids JSONB NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b7_ai_usage (id TEXT PRIMARY KEY, model TEXT NOT NULL, capability TEXT NOT NULL, exam_id TEXT, session_id TEXT, units INTEGER NOT NULL, cost_micro BIGINT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b7_ai_usage ON b7_ai_usage (model, at);
CREATE TABLE b7_model_health (id TEXT PRIMARY KEY, model TEXT NOT NULL, ok INTEGER NOT NULL, latency_ms DOUBLE PRECISION, error TEXT, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b7_model_health ON b7_model_health (model, at);
CREATE TABLE b7_provider_calls (id TEXT PRIMARY KEY, capability TEXT NOT NULL, provider TEXT NOT NULL, ok INTEGER NOT NULL, latency_ms DOUBLE PRECISION, at TIMESTAMPTZ NOT NULL);

-- SEC / OBS
CREATE TABLE b7_key_registry (key_id TEXT PRIMARY KEY, purpose TEXT NOT NULL, fingerprint TEXT NOT NULL, first_seen_at TIMESTAMPTZ NOT NULL, retire_after TIMESTAMPTZ, state TEXT NOT NULL CHECK (state IN ('active','retiring','retired')), updated_at TIMESTAMPTZ NOT NULL);
CREATE TABLE b7_security_playbook_steps (id TEXT PRIMARY KEY, incident_id TEXT NOT NULL, step TEXT NOT NULL, done_by TEXT, done_at TIMESTAMPTZ, UNIQUE (incident_id, step));
CREATE TABLE b7_slos (id TEXT PRIMARY KEY, sli TEXT NOT NULL UNIQUE, target DOUBLE PRECISION NOT NULL, window_days INTEGER NOT NULL, updated_by TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL);
CREATE TABLE b7_escalation_levels (id TEXT PRIMARY KEY, severity TEXT NOT NULL, level INTEGER NOT NULL, after_minutes INTEGER NOT NULL, target TEXT NOT NULL, UNIQUE (severity, level));
CREATE TABLE b7_escalations (id TEXT PRIMARY KEY, alert_id TEXT NOT NULL, level INTEGER NOT NULL, target TEXT NOT NULL, at TIMESTAMPTZ NOT NULL, UNIQUE (alert_id, level));
CREATE TABLE b7_runbooks (code TEXT PRIMARY KEY, title TEXT NOT NULL, trigger_kind TEXT, steps JSONB NOT NULL, owner TEXT, last_reviewed_at TIMESTAMPTZ, last_drilled_at TIMESTAMPTZ, source TEXT, updated_at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b7_runbooks_trigger ON b7_runbooks (trigger_kind);

-- QA / EVD
CREATE TABLE b7_authz_baselines (id TEXT PRIMARY KEY, matrix_hash TEXT NOT NULL, matrix JSONB NOT NULL, created_by TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b7_test_runs (id TEXT PRIMARY KEY, command TEXT NOT NULL, passed INTEGER NOT NULL, failed INTEGER NOT NULL, skipped INTEGER NOT NULL, duration_ms DOUBLE PRECISION, tree_hash TEXT NOT NULL, node_version TEXT NOT NULL, platform TEXT NOT NULL, passed_names JSONB NOT NULL, failed_names JSONB NOT NULL, recorded_by TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b7_acceptance (id TEXT PRIMARY KEY, feature_code TEXT NOT NULL, criterion TEXT NOT NULL, test_pattern TEXT NOT NULL, created_by TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL, UNIQUE (feature_code, criterion));
CREATE TABLE b7_scan_results (id TEXT PRIMARY KEY, evidence_id TEXT, verdict TEXT NOT NULL CHECK (verdict IN ('clean','suspicious','infected','error')), engine TEXT NOT NULL, detail JSONB NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b7_scan_results ON b7_scan_results (evidence_id, at);
CREATE TABLE b7_evidence_lifecycle (id TEXT PRIMARY KEY, evidence_id TEXT NOT NULL, from_state TEXT, to_state TEXT NOT NULL, actor TEXT NOT NULL, reason TEXT, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b7_evidence_lifecycle ON b7_evidence_lifecycle (evidence_id, at);
CREATE TABLE b7_evidence_derivatives (id TEXT PRIMARY KEY, evidence_id TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL, deleted_at TIMESTAMPTZ, UNIQUE (evidence_id, kind, ref));
CREATE TABLE b7_provenance (id TEXT PRIMARY KEY, evidence_id TEXT NOT NULL, seq INTEGER NOT NULL, step TEXT NOT NULL, actor TEXT NOT NULL, detail JSONB NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL, at TIMESTAMPTZ NOT NULL, UNIQUE (evidence_id, seq));
CREATE TABLE b7_restore_runs (id TEXT PRIMARY KEY, evidence_id TEXT NOT NULL, source TEXT NOT NULL, outcome TEXT NOT NULL, actor TEXT NOT NULL, detail JSONB NOT NULL, at TIMESTAMPTZ NOT NULL);

-- SES / INC
CREATE TABLE b7_expiry_runs (id TEXT PRIMARY KEY, examined INTEGER NOT NULL, expired INTEGER NOT NULL, held INTEGER NOT NULL, actor TEXT NOT NULL, dry_run INTEGER NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b7_client_skew (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, skew_ms DOUBLE PRECISION NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b7_client_skew ON b7_client_skew (session_id, at);
CREATE TABLE b7_time_credits (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, interruption_id TEXT NOT NULL, credited_ms INTEGER NOT NULL, reason TEXT NOT NULL, decided_by TEXT NOT NULL, at TIMESTAMPTZ NOT NULL, UNIQUE (session_id, interruption_id));
CREATE TABLE b7_finalization_repairs (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, problem TEXT NOT NULL, action TEXT NOT NULL, actor TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b7_recovery_grants (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('reconnect','unlock','device_replace','restart_media')), requested_by TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('requested','approved','denied','used','expired')), approver TEXT, requested_at TIMESTAMPTZ NOT NULL, decided_at TIMESTAMPTZ, expires_at TIMESTAMPTZ, used_at TIMESTAMPTZ);
CREATE INDEX idx_b7_recovery_grants ON b7_recovery_grants (session_id, status);
CREATE TABLE b7_incident_suggestions (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, event_ids JSONB NOT NULL, score DOUBLE PRECISION NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('open','accepted','rejected')), created_at TIMESTAMPTZ NOT NULL, decided_by TEXT, incident_id TEXT);
CREATE TABLE b7_appeal_acks (id TEXT PRIMARY KEY, incident_id TEXT NOT NULL, review_id TEXT NOT NULL UNIQUE, due_at TIMESTAMPTZ NOT NULL, acked_by TEXT, acked_at TIMESTAMPTZ);
CREATE TABLE b7_case_exports (id TEXT PRIMARY KEY, incident_id TEXT NOT NULL, actor TEXT NOT NULL, purpose TEXT NOT NULL, bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, anonymised INTEGER NOT NULL, at TIMESTAMPTZ NOT NULL);

-- PERF / DEP / OPS / NOT / API / SUP
CREATE TABLE b7_benchmarks (id TEXT PRIMARY KEY, name TEXT NOT NULL, ops_per_sec DOUBLE PRECISION NOT NULL, mean_ms DOUBLE PRECISION NOT NULL, p95_ms DOUBLE PRECISION NOT NULL, node TEXT NOT NULL, run_label TEXT, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b7_benchmarks ON b7_benchmarks (name, at);
CREATE TABLE b7_releases (id TEXT PRIMARY KEY, version TEXT NOT NULL, git_sha TEXT, deployed_by TEXT NOT NULL, deployed_at TIMESTAMPTZ NOT NULL, previous_version TEXT, notes TEXT, migrations JSONB NOT NULL, status TEXT NOT NULL CHECK (status IN ('deployed','rolled_back')));
CREATE TABLE b7_oncall (id TEXT PRIMARY KEY, unit TEXT NOT NULL, person TEXT NOT NULL, contact TEXT NOT NULL, starts_at TIMESTAMPTZ NOT NULL, ends_at TIMESTAMPTZ NOT NULL, created_by TEXT NOT NULL);
CREATE INDEX idx_b7_oncall ON b7_oncall (unit, starts_at);
CREATE TABLE b7_runbook_runs (id TEXT PRIMARY KEY, runbook_code TEXT NOT NULL, alert_id TEXT, started_by TEXT NOT NULL, started_at TIMESTAMPTZ NOT NULL, finished_at TIMESTAMPTZ, steps_done JSONB NOT NULL, outcome TEXT);
CREATE TABLE b7_dependencies (provider TEXT PRIMARY KEY, kind TEXT NOT NULL, owner TEXT, sla TEXT, data_processed TEXT, fallback TEXT, contract_renews_on TIMESTAMPTZ, notes TEXT, updated_by TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL);
CREATE TABLE b7_alert_routes (id TEXT PRIMARY KEY, kind_pattern TEXT NOT NULL, min_severity TEXT NOT NULL CHECK (min_severity IN ('low','medium','high','critical')), channel TEXT NOT NULL CHECK (channel IN ('ops','email','helpdesk')), target TEXT, quiet_hours_bypass INTEGER NOT NULL, created_by TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL);
CREATE TABLE b7_provider_health (id TEXT PRIMARY KEY, provider TEXT NOT NULL, ok INTEGER NOT NULL, detail TEXT, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b7_provider_health ON b7_provider_health (provider, at);
CREATE TABLE b7_support_escalations (id TEXT PRIMARY KEY, ticket_ref TEXT NOT NULL, session_id TEXT, severity TEXT NOT NULL CHECK (severity IN ('low','medium','high','critical')), summary TEXT NOT NULL, diagnostics JSONB NOT NULL, status TEXT NOT NULL CHECK (status IN ('open','acknowledged','resolved')), created_by TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL, resolved_at TIMESTAMPTZ);
CREATE TABLE b7_support_notes (id TEXT PRIMARY KEY, ticket_ref TEXT NOT NULL, session_id TEXT, author TEXT NOT NULL, body TEXT NOT NULL, resolution_code TEXT, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b7_support_notes ON b7_support_notes (ticket_ref, at);
