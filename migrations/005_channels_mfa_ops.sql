-- Batch 4: MFA enrolment, deletion certificates, backup drill log, reviewer-feedback calibration, pull-sync cursors, cost usage.
CREATE TABLE mfa_enrolments (
  user_ref      TEXT NOT NULL,
  institution_id TEXT NOT NULL,
  secret_enc    TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('pending','active','revoked')),
  last_step     BIGINT,
  failed_count  INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL,
  confirmed_at  TIMESTAMPTZ,
  PRIMARY KEY (user_ref, institution_id)
);
CREATE TABLE deletion_certificates (
  id            TEXT PRIMARY KEY,
  evidence_id   TEXT NOT NULL,
  session_id    TEXT,
  outcome       TEXT NOT NULL CHECK (outcome IN ('verified','failed')),
  detail        JSONB NOT NULL,
  signature     TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL
);
CREATE TABLE recovery_drills (
  id            TEXT PRIMARY KEY,
  kind          TEXT NOT NULL,
  result        TEXT NOT NULL CHECK (result IN ('pass','fail')),
  detail        JSONB NOT NULL,
  run_by        TEXT NOT NULL,
  run_at        TIMESTAMPTZ NOT NULL
);
CREATE TABLE detector_calibrations (
  id            TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL,
  rule_ref      TEXT NOT NULL,
  from_threshold DOUBLE PRECISION NOT NULL,
  to_threshold  DOUBLE PRECISION NOT NULL,
  basis         JSONB NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('proposed','approved','rejected')),
  proposed_by   TEXT NOT NULL,
  decided_by    TEXT,
  created_at    TIMESTAMPTZ NOT NULL,
  decided_at    TIMESTAMPTZ
);
CREATE TABLE portal_pull_state (
  resource      TEXT PRIMARY KEY,
  cursor        TEXT,
  last_ok_at    TIMESTAMPTZ,
  last_error    TEXT,
  last_count    INTEGER
);
CREATE TABLE inference_usage (
  id            TEXT PRIMARY KEY,
  exam_id       TEXT NOT NULL,
  session_id    TEXT,
  kind          TEXT NOT NULL,
  units         DOUBLE PRECISION NOT NULL,
  recorded_at   TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_inference_usage_exam ON inference_usage (exam_id, recorded_at);

