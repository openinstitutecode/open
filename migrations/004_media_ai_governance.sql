-- Batch 3: live media signalling, detector samples and isolated AI jobs, recording continuity, redaction, vendor governance,
-- penetration-test findings, practical assessments, QA run records and a shared rate-limit store. Purely additive.

CREATE TABLE media_rooms (
  id                  TEXT PRIMARY KEY,
  session_id          TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  kind                TEXT NOT NULL CHECK (kind IN ('primary_cam','secondary_cam','screen','mic')),
  provider            TEXT NOT NULL CHECK (provider IN ('p2p','external')),
  external_room       TEXT,
  publisher_device_id TEXT,
  state               TEXT NOT NULL CHECK (state IN ('open','live','closed')),
  created_at          TIMESTAMPTZ NOT NULL,
  closed_at           TIMESTAMPTZ,
  UNIQUE (session_id, kind)
);

CREATE TABLE media_viewers (
  id         TEXT PRIMARY KEY,
  room_id    TEXT NOT NULL REFERENCES media_rooms(id) ON DELETE CASCADE,
  user_ref   TEXT NOT NULL,
  role       TEXT NOT NULL,
  purpose    TEXT NOT NULL,
  joined_at  TIMESTAMPTZ NOT NULL,
  left_at    TIMESTAMPTZ
);
CREATE INDEX idx_media_viewers_room ON media_viewers (room_id, left_at);

CREATE TABLE media_signals (
  id          TEXT PRIMARY KEY,
  room_id     TEXT NOT NULL REFERENCES media_rooms(id) ON DELETE CASCADE,
  viewer_id   TEXT NOT NULL,
  direction   TEXT NOT NULL CHECK (direction IN ('to_publisher','to_viewer')),
  kind        TEXT NOT NULL CHECK (kind IN ('offer','answer','ice')),
  payload     JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ
);
CREATE INDEX idx_media_signals_box ON media_signals (room_id, direction, consumed_at);

CREATE TABLE ai_samples (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  detector   TEXT NOT NULL,
  value      JSONB NOT NULL,
  confidence DOUBLE PRECISION,
  model_ref  JSONB,
  at         TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_ai_samples_lookup ON ai_samples (session_id, detector, at);

CREATE TABLE ai_jobs (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  detector    TEXT NOT NULL,
  payload     JSONB NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('queued','running','done','failed','dropped','expired')),
  attempts    INTEGER NOT NULL DEFAULT 0,
  result      JSONB,
  error       TEXT,
  created_at  TIMESTAMPTZ NOT NULL,
  started_at  TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  deadline_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_ai_jobs_status ON ai_jobs (status, created_at);

CREATE TABLE ai_circuits (
  detector             TEXT PRIMARY KEY,
  state                TEXT NOT NULL CHECK (state IN ('closed','open','half_open')),
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  opened_at            TIMESTAMPTZ,
  updated_at           TIMESTAMPTZ NOT NULL
);

CREATE TABLE recording_segments (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('screen','primary_cam','secondary_cam','mic')),
  seq         INTEGER NOT NULL,
  evidence_id TEXT NOT NULL REFERENCES proctoring_evidence(id),
  started_at  TIMESTAMPTZ NOT NULL,
  ended_at    TIMESTAMPTZ NOT NULL,
  bytes       BIGINT NOT NULL,
  sha256      TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL,
  UNIQUE (session_id, kind, seq)
);

CREATE TABLE rate_limit_buckets (
  bucket     TEXT PRIMARY KEY,
  tokens     DOUBLE PRECISION NOT NULL,
  updated_ms BIGINT NOT NULL
);

CREATE TABLE redaction_jobs (
  id           TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL,
  session_id   TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  evidence_id  TEXT,
  requested_by TEXT NOT NULL,
  rules        JSONB NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('completed','manifest_only','refused')),
  source_hash  TEXT NOT NULL,
  output_hash  TEXT,
  output       TEXT,
  report       JSONB NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_redaction_session ON redaction_jobs (session_id);

CREATE TABLE vendors (
  id                 TEXT PRIMARY KEY,
  institution_id     TEXT NOT NULL,
  name               TEXT NOT NULL,
  role               TEXT NOT NULL CHECK (role IN ('processor','subprocessor','hosting','tool')),
  parent_id          TEXT,
  purpose            TEXT NOT NULL,
  data_categories    JSONB NOT NULL,
  hosting_country    TEXT NOT NULL,
  transfer_mechanism TEXT,
  dpa_ref            TEXT,
  status             TEXT NOT NULL CHECK (status IN ('active','under_review','terminated')),
  review_due_at      TIMESTAMPTZ NOT NULL,
  created_by         TEXT NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL,
  updated_at         TIMESTAMPTZ NOT NULL,
  UNIQUE (institution_id, name)
);

CREATE TABLE pentest_runs (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,
  run_by      TEXT NOT NULL,
  started_at  TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  summary     JSONB
);

CREATE TABLE pentest_findings (
  id         TEXT PRIMARY KEY,
  run_id     TEXT NOT NULL REFERENCES pentest_runs(id) ON DELETE CASCADE,
  severity   TEXT NOT NULL CHECK (severity IN ('info','low','medium','high','critical')),
  area       TEXT NOT NULL,
  target     TEXT NOT NULL,
  detail     TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('open','fixed','accepted')),
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE practical_assessments (
  id              TEXT PRIMARY KEY,
  institution_id  TEXT NOT NULL,
  session_id      TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  assessment_ref  TEXT NOT NULL,
  station         TEXT NOT NULL,
  competency_units JSONB NOT NULL,
  assessor        TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('planned','in_progress','completed','signed_off')),
  outcome         TEXT,
  signed_off_by   TEXT,
  created_at      TIMESTAMPTZ NOT NULL,
  updated_at      TIMESTAMPTZ NOT NULL,
  UNIQUE (session_id, assessment_ref)
);

CREATE TABLE practical_observations (
  id           TEXT PRIMARY KEY,
  practical_id TEXT NOT NULL REFERENCES practical_assessments(id) ON DELETE CASCADE,
  unit_ref     TEXT NOT NULL,
  rating       TEXT NOT NULL CHECK (rating IN ('competent','not_yet_competent','not_observed')),
  note         TEXT,
  evidence_id  TEXT,
  recorded_by  TEXT NOT NULL,
  observed_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_practical_obs ON practical_observations (practical_id, unit_ref, observed_at);

CREATE TABLE qa_runs (
  id             TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL,
  suite          TEXT NOT NULL,
  subject        JSONB NOT NULL,
  result         TEXT NOT NULL CHECK (result IN ('pass','fail','blocked','not_run')),
  details        JSONB,
  run_by         TEXT NOT NULL,
  run_at         TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_qa_runs_suite ON qa_runs (institution_id, suite, run_at);
