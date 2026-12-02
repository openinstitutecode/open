-- Batch 9: the last candidate pages and the completion of the six partial items.
-- Additive only: no existing table is altered.

-- CAN-012 / CAN-013 / CAN-014 / CAN-022 / CAN-024: candidate pages
CREATE TABLE b9_pair_events (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, action TEXT NOT NULL CHECK (action IN ('code_issued','code_refused','unpaired','paired_seen')), detail TEXT, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b9_pair_events ON b9_pair_events (session_id, at);
CREATE TABLE b9_preview_checks (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, device_id TEXT NOT NULL, metrics JSONB NOT NULL, verdict JSONB NOT NULL, ok INTEGER NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b9_preview_checks ON b9_preview_checks (session_id, device_id, at);
CREATE TABLE b9_seb_attempts (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, ok INTEGER NOT NULL, reason TEXT, detected JSONB, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b9_seb_attempts ON b9_seb_attempts (session_id, at);
CREATE TABLE b9_cand_emergencies (
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('medical','safety','power','family','other')), detail TEXT,
  status TEXT NOT NULL CHECK (status IN ('open','acknowledged','ready','closed')), declared_at TIMESTAMPTZ NOT NULL,
  paused INTEGER NOT NULL, acknowledged_by TEXT, acknowledged_at TIMESTAMPTZ, ready_at TIMESTAMPTZ, closed_by TEXT, closed_at TIMESTAMPTZ, resolution TEXT, paused_ms INTEGER
);
CREATE INDEX idx_b9_cand_emergencies ON b9_cand_emergencies (status, declared_at);
CREATE INDEX idx_b9_cand_emergencies_s ON b9_cand_emergencies (session_id, declared_at);
CREATE TABLE b9_resume_confirmations (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, actor TEXT NOT NULL, outcome TEXT NOT NULL CHECK (outcome IN ('resumed','needs_staff','refused')), reason TEXT, device_match INTEGER, remaining_ms INTEGER, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b9_resume_confirmations ON b9_resume_confirmations (session_id, at);

-- AUT-004: token revocation strategy
CREATE TABLE b9_idp_revocations (id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('sid','sub')), value TEXT NOT NULL, reason TEXT NOT NULL, revoked_at TIMESTAMPTZ NOT NULL, expires_at TIMESTAMPTZ NOT NULL, UNIQUE (kind, value));
CREATE TABLE b9_logout_tokens (id TEXT PRIMARY KEY, jti TEXT NOT NULL UNIQUE, issuer TEXT NOT NULL, sub TEXT, sid TEXT, received_at TIMESTAMPTZ NOT NULL, outcome JSONB NOT NULL);
CREATE INDEX idx_b9_logout_tokens ON b9_logout_tokens (received_at);
CREATE TABLE b9_logout_rejections (id TEXT PRIMARY KEY, reason TEXT NOT NULL, detail TEXT, at TIMESTAMPTZ NOT NULL);

-- DB-020: database failure recovery
CREATE TABLE b9_db_outages (id TEXT PRIMARY KEY, started_at TIMESTAMPTZ NOT NULL, ended_at TIMESTAMPTZ, failures INTEGER NOT NULL, retries INTEGER NOT NULL, shed INTEGER NOT NULL, last_error TEXT, recovered INTEGER NOT NULL);
CREATE INDEX idx_b9_db_outages ON b9_db_outages (started_at);

-- EVD-019: evidence redaction of images, audio and video
CREATE TABLE b9_media_redactions (
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL, source_evidence_id TEXT NOT NULL, derived_evidence_id TEXT, method TEXT NOT NULL, rules JSONB NOT NULL,
  verification JSONB NOT NULL, source_sha256 TEXT NOT NULL, output_sha256 TEXT, status TEXT NOT NULL CHECK (status IN ('completed','refused','failed')), reason TEXT, requested_by TEXT NOT NULL, at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_b9_media_redactions ON b9_media_redactions (source_evidence_id, at);

-- SEC-004: CSRF enforcement
CREATE TABLE b9_csrf_refusals (id TEXT PRIMARY KEY, reason TEXT NOT NULL, method TEXT NOT NULL, path TEXT NOT NULL, origin TEXT, site TEXT, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b9_csrf_refusals ON b9_csrf_refusals (at);

-- QA-003: unit-test coverage
CREATE TABLE b9_coverage_runs (id TEXT PRIMARY KEY, source TEXT NOT NULL, lines_pct DOUBLE PRECISION NOT NULL, branches_pct DOUBLE PRECISION NOT NULL, funcs_pct DOUBLE PRECISION NOT NULL, files INTEGER NOT NULL, report JSONB NOT NULL, gate_ok INTEGER NOT NULL, actor TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b9_coverage_runs ON b9_coverage_runs (at);

-- AIM-002: model pinning enforcement
CREATE TABLE b9_model_pin_exceptions (id TEXT PRIMARY KEY, workflow TEXT NOT NULL, reason TEXT NOT NULL, granted_by TEXT NOT NULL, granted_at TIMESTAMPTZ NOT NULL, expires_at TIMESTAMPTZ NOT NULL, revoked_at TIMESTAMPTZ, revoked_by TEXT);
CREATE INDEX idx_b9_model_pin_exceptions ON b9_model_pin_exceptions (workflow, expires_at);
