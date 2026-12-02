-- 003: append-only session attestations (device checks, consents, confirmations) and reusable policy templates. Additive only.
CREATE TABLE session_attestations (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  subject     TEXT NOT NULL DEFAULT '',          -- e.g. a device id; empty when the attestation is about the whole session
  actor       TEXT NOT NULL,                     -- candidate student_ref, staff user_ref or 'system'
  payload     JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_attest_session ON session_attestations (session_id, kind, subject);

CREATE TABLE policy_templates (
  id             TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL,
  name           TEXT NOT NULL,
  description    TEXT,
  settings       JSONB NOT NULL,                 -- a partial settings object, validated before it is stored
  version        INTEGER NOT NULL DEFAULT 1,
  created_by     TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL,
  retired_at     TIMESTAMPTZ,
  UNIQUE (institution_id, name)
);
