-- Batch 8: user-interface back ends (reviewer, invigilator, administrator, candidate), UX verification and the remaining partial items.
-- Additive only: no existing table is altered.

-- REV
CREATE TABLE b8_workspace_views (id TEXT PRIMARY KEY, incident_id TEXT NOT NULL, viewer TEXT NOT NULL, section TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b8_ws_views ON b8_workspace_views (incident_id, at);
CREATE TABLE b8_fairness_signoffs (id TEXT PRIMARY KEY, incident_id TEXT NOT NULL, reviewer TEXT NOT NULL, ok INTEGER NOT NULL, result JSONB NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b8_fairness ON b8_fairness_signoffs (incident_id, at);
CREATE TABLE b8_report_exports (id TEXT PRIMARY KEY, actor TEXT NOT NULL, kind TEXT NOT NULL, scope_ref TEXT NOT NULL, purpose TEXT NOT NULL, format TEXT NOT NULL, sha256 TEXT NOT NULL, bytes INTEGER NOT NULL, body TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL, downloads INTEGER NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b8_exports ON b8_report_exports (actor, at);
CREATE TABLE b8_closures (id TEXT PRIMARY KEY, incident_id TEXT NOT NULL UNIQUE, closed_by TEXT NOT NULL, summary JSONB NOT NULL, at TIMESTAMPTZ NOT NULL);

-- UX
CREATE TABLE b8_saved_filters (id TEXT PRIMARY KEY, owner TEXT NOT NULL, view TEXT NOT NULL, name TEXT NOT NULL, filter JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL, UNIQUE (owner, view, name));
CREATE TABLE b8_form_drafts (owner TEXT NOT NULL, form_key TEXT NOT NULL, data TEXT NOT NULL, version INTEGER NOT NULL, updated_at TIMESTAMPTZ NOT NULL, PRIMARY KEY (owner, form_key));
CREATE TABLE b8_submit_tokens (token TEXT PRIMARY KEY, owner TEXT NOT NULL, form_key TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('issued','processing','done','failed')), response JSONB, created_at TIMESTAMPTZ NOT NULL, finished_at TIMESTAMPTZ);
CREATE TABLE b8_ui_errors (id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL UNIQUE, page TEXT NOT NULL, message TEXT NOT NULL, stack TEXT, user_agent TEXT, release TEXT, count INTEGER NOT NULL, first_at TIMESTAMPTZ NOT NULL, last_at TIMESTAMPTZ NOT NULL);
CREATE TABLE b8_confirmations (id TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, phrase TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL);
CREATE TABLE b8_ui_audits (id TEXT PRIMARY KEY, kind TEXT NOT NULL, findings JSONB NOT NULL, ok INTEGER NOT NULL, actor TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);

-- INV
CREATE TABLE b8_review_checklists (session_id TEXT NOT NULL, item TEXT NOT NULL, done_by TEXT NOT NULL, done_at TIMESTAMPTZ NOT NULL, note TEXT, PRIMARY KEY (session_id, item));
CREATE TABLE b8_escalations (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, from_user TEXT NOT NULL, to_role TEXT NOT NULL, reason TEXT NOT NULL, severity TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('open','taken','resolved')), taken_by TEXT, created_at TIMESTAMPTZ NOT NULL, resolved_at TIMESTAMPTZ, resolution TEXT);
CREATE INDEX idx_b8_escalations ON b8_escalations (status, created_at);
CREATE TABLE b8_waiting_decisions (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, action TEXT NOT NULL, actor TEXT NOT NULL, reason TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b8_triage (incident_id TEXT PRIMARY KEY, priority INTEGER NOT NULL, band TEXT NOT NULL, factors JSONB NOT NULL, computed_by TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);

-- CAN
CREATE TABLE b8_cand_acks (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, key TEXT NOT NULL, at TIMESTAMPTZ NOT NULL, UNIQUE (session_id, key));
CREATE TABLE b8_cand_requests (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('open','answered','closed')), answer TEXT, created_at TIMESTAMPTZ NOT NULL, answered_by TEXT, answered_at TIMESTAMPTZ);
CREATE INDEX idx_b8_cand_requests ON b8_cand_requests (session_id, created_at);

-- ADM
CREATE TABLE b8_policy_drafts (id TEXT PRIMARY KEY, policy_id TEXT NOT NULL, base_version INTEGER NOT NULL, settings JSONB NOT NULL, note TEXT NOT NULL, author TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('draft','activated','discarded')), created_at TIMESTAMPTZ NOT NULL, updated_at TIMESTAMPTZ NOT NULL);
CREATE TABLE b8_device_rules (id TEXT PRIMARY KEY, browser TEXT NOT NULL, min_version INTEGER NOT NULL, os TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('supported','warn','blocked')), note TEXT, updated_by TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL, UNIQUE (browser, os));
CREATE TABLE b8_trusted_origins (id TEXT PRIMARY KEY, origin TEXT NOT NULL UNIQUE, purpose TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('active','revoked')), added_by TEXT NOT NULL, added_at TIMESTAMPTZ NOT NULL, expires_at TIMESTAMPTZ, revoked_at TIMESTAMPTZ);
CREATE TABLE b8_ops_acks (alert_id TEXT PRIMARY KEY, acked_by TEXT NOT NULL, note TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b8_provider_configs (name TEXT PRIMARY KEY, settings JSONB NOT NULL, enabled INTEGER NOT NULL, updated_by TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL);
CREATE TABLE b8_admin_changes (id TEXT PRIMARY KEY, actor TEXT NOT NULL, area TEXT NOT NULL, target TEXT NOT NULL, before JSONB, after JSONB, note TEXT, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b8_admin_changes ON b8_admin_changes (area, at);
CREATE TABLE b8_report_runs (id TEXT PRIMARY KEY, kind TEXT NOT NULL, params JSONB NOT NULL, result JSONB NOT NULL, actor TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);

-- partial items
CREATE TABLE b8_orphan_actions (id TEXT PRIMARY KEY, storage_key TEXT NOT NULL, action TEXT NOT NULL, size_bytes INTEGER, actor TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b8_termination_cleanups (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, steps JSONB NOT NULL, ok INTEGER NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b8_model_pin_checks (id TEXT PRIMARY KEY, workflow TEXT NOT NULL, model_id TEXT, allowed INTEGER NOT NULL, reason TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b8_restore_verifications (id TEXT PRIMARY KEY, backup_ref TEXT NOT NULL, kind TEXT NOT NULL, ok INTEGER NOT NULL, detail JSONB NOT NULL, actor TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b8_authz_regressions (id TEXT PRIMARY KEY, routes INTEGER NOT NULL, mismatches INTEGER NOT NULL, detail JSONB NOT NULL, actor TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b8_session_creation_checks (id TEXT PRIMARY KEY, exam_id TEXT NOT NULL, student_ref TEXT NOT NULL, parallel INTEGER NOT NULL, sessions_created INTEGER NOT NULL, ok INTEGER NOT NULL, at TIMESTAMPTZ NOT NULL);
