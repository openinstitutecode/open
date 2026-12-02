-- Batch G2: candidate exam-time depth and self-service (FE-CAN-101 to FE-CAN-177).
-- Additive only: no existing table is altered. Every table is prefixed g2_.

-- Instructions: which sections were read, and the read receipt (FE-CAN-101)
CREATE TABLE g2_instruction_reads (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL,
  section_key TEXT NOT NULL,
  lang        TEXT NOT NULL,
  dwell_ms    INTEGER NOT NULL,
  at          TIMESTAMPTZ NOT NULL,
  UNIQUE (session_id, section_key)
);
CREATE INDEX idx_g2_instruction_reads ON g2_instruction_reads (session_id, at);
CREATE TABLE g2_instruction_receipts (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL UNIQUE,
  lang        TEXT NOT NULL,
  sections    INTEGER NOT NULL,
  total_dwell_ms INTEGER NOT NULL,
  at          TIMESTAMPTZ NOT NULL
);

-- Candidate preferences: language, reading comfort, contact method, tour (FE-CAN-102, 103, 165, 174)
CREATE TABLE g2_cand_prefs (
  student_ref    TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL,
  lang           TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en','sw')),
  show_both      INTEGER NOT NULL DEFAULT 0,
  large_print    INTEGER NOT NULL DEFAULT 0,
  audio          INTEGER NOT NULL DEFAULT 0,
  contact_method TEXT NOT NULL DEFAULT 'email' CHECK (contact_method IN ('email','sms','portal')),
  contact_email  TEXT,
  contact_phone  TEXT,
  notify_deadlines INTEGER NOT NULL DEFAULT 1,
  notify_messages  INTEGER NOT NULL DEFAULT 1,
  tour_done      INTEGER NOT NULL DEFAULT 0,
  tour_step      INTEGER NOT NULL DEFAULT 0,
  updated_at     TIMESTAMPTZ NOT NULL
);

-- Consent with the exact text version the candidate saw (FE-CAN-104)
CREATE TABLE g2_consents (
  id           TEXT PRIMARY KEY,
  session_id   TEXT NOT NULL,
  version_hash TEXT NOT NULL,
  items        JSONB NOT NULL,
  lang         TEXT NOT NULL,
  at           TIMESTAMPTZ NOT NULL,
  UNIQUE (session_id, version_hash)
);
CREATE INDEX idx_g2_consents ON g2_consents (session_id, at);

-- Arrangements confirmation (FE-CAN-105)
CREATE TABLE g2_arrangement_confirms (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL UNIQUE,
  outcome    TEXT NOT NULL CHECK (outcome IN ('correct','incorrect')),
  note       TEXT,
  at         TIMESTAMPTZ NOT NULL
);

-- Message threads between a candidate and staff: identity help, questions to the invigilator, staff messages (FE-CAN-108, 132, 134)
CREATE TABLE g2_threads (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('identity_help','question','staff','problem')),
  subject    TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('open','answered','closed')),
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_g2_threads ON g2_threads (session_id, updated_at);
CREATE INDEX idx_g2_threads_open ON g2_threads (status, kind, updated_at);
CREATE TABLE g2_thread_messages (
  id          TEXT PRIMARY KEY,
  thread_id   TEXT NOT NULL,
  author_role TEXT NOT NULL CHECK (author_role IN ('candidate','staff','system')),
  author      TEXT NOT NULL,
  body        TEXT NOT NULL,
  at          TIMESTAMPTZ NOT NULL,
  read_at     TIMESTAMPTZ
);
CREATE INDEX idx_g2_thread_messages ON g2_thread_messages (thread_id, at);

-- Room scan steps (FE-CAN-109)
CREATE TABLE g2_room_scan (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  step_key   TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('done','skipped')),
  note       TEXT,
  at         TIMESTAMPTZ NOT NULL,
  UNIQUE (session_id, step_key)
);

-- Preflight: checks the candidate chose to skip where policy allows (FE-CAN-116, 117)
CREATE TABLE g2_preflight_skips (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  check_key  TEXT NOT NULL,
  reason     TEXT NOT NULL,
  at         TIMESTAMPTZ NOT NULL,
  UNIQUE (session_id, check_key)
);

-- Network tests with stability (FE-CAN-115)
CREATE TABLE g2_network_tests (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  samples    INTEGER NOT NULL,
  median_ms  DOUBLE PRECISION,
  jitter_ms  DOUBLE PRECISION,
  loss_pct   DOUBLE PRECISION NOT NULL,
  down_kbps  DOUBLE PRECISION,
  up_kbps    DOUBLE PRECISION,
  verdict    TEXT NOT NULL CHECK (verdict IN ('good','fair','poor','unusable')),
  detail     JSONB NOT NULL,
  at         TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_g2_network_tests ON g2_network_tests (session_id, at);

-- Second-camera phone health (FE-CAN-120)
CREATE TABLE g2_device_battery (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  device_id  TEXT NOT NULL,
  level      DOUBLE PRECISION NOT NULL,
  charging   INTEGER NOT NULL,
  at         TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_g2_device_battery ON g2_device_battery (session_id, device_id, at);

-- Question flags (FE-CAN-126)
CREATE TABLE g2_question_flags (
  session_id   TEXT NOT NULL,
  question_ref TEXT NOT NULL,
  flagged      INTEGER NOT NULL,
  updated_at   TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (session_id, question_ref)
);
CREATE TABLE g2_question_visits (
  session_id   TEXT NOT NULL,
  question_ref TEXT NOT NULL,
  visits       INTEGER NOT NULL,
  first_at     TIMESTAMPTZ NOT NULL,
  last_at      TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (session_id, question_ref)
);

-- Breaks (FE-CAN-141)
CREATE TABLE g2_breaks (
  id                TEXT PRIMARY KEY,
  session_id        TEXT NOT NULL,
  reason            TEXT NOT NULL,
  minutes_requested INTEGER NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('requested','approved','declined','started','returned','expired','cancelled')),
  decided_by        TEXT,
  decided_at        TIMESTAMPTZ,
  decision_note     TEXT,
  minutes_granted   INTEGER,
  started_at        TIMESTAMPTZ,
  returned_at       TIMESTAMPTZ,
  paused_ms         INTEGER,
  clock_stops       INTEGER NOT NULL DEFAULT 1,
  created_at        TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_g2_breaks ON g2_breaks (session_id, created_at);
CREATE INDEX idx_g2_breaks_open ON g2_breaks (status, created_at);

-- Early-finish intents (FE-CAN-143)
CREATE TABLE g2_submit_intents (
  id             TEXT PRIMARY KEY,
  session_id     TEXT NOT NULL,
  time_left_ms   INTEGER NOT NULL,
  phrase_required INTEGER NOT NULL,
  phrase_ok      INTEGER NOT NULL,
  unanswered     INTEGER NOT NULL,
  flagged        INTEGER NOT NULL,
  at             TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_g2_submit_intents ON g2_submit_intents (session_id, at);

-- Receipt copies by email (FE-CAN-146)
CREATE TABLE g2_receipt_emails (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  to_hash    TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('queued','sent','failed')),
  detail     TEXT,
  at         TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_g2_receipt_emails ON g2_receipt_emails (session_id, at);

-- Feedback and one-question pulse (FE-CAN-176, 177)
CREATE TABLE g2_feedback (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('pulse','form')),
  score      INTEGER,
  answers    JSONB NOT NULL,
  comment    TEXT,
  at         TIMESTAMPTZ NOT NULL,
  UNIQUE (session_id, kind)
);

-- Explanation attachments, deadline extensions and released evidence (FE-CAN-149, 150, 153)
CREATE TABLE g2_incident_files (
  id          TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL,
  student_ref TEXT NOT NULL,
  name        TEXT NOT NULL,
  mime        TEXT NOT NULL,
  size_bytes  INTEGER NOT NULL,
  sha256      TEXT NOT NULL,
  content_b64 TEXT NOT NULL,
  at          TIMESTAMPTZ NOT NULL,
  removed_at  TIMESTAMPTZ
);
CREATE INDEX idx_g2_incident_files ON g2_incident_files (incident_id, at);
CREATE TABLE g2_deadline_extensions (
  id          TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL,
  student_ref TEXT NOT NULL,
  days        INTEGER NOT NULL,
  reason      TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('requested','granted','declined')),
  decided_by  TEXT,
  decided_at  TIMESTAMPTZ,
  note        TEXT,
  new_due_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_g2_deadline_extensions ON g2_deadline_extensions (incident_id, created_at);
CREATE TABLE g2_evidence_releases (
  id          TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL,
  released_by TEXT NOT NULL,
  note        TEXT,
  released_at TIMESTAMPTZ NOT NULL,
  UNIQUE (incident_id, evidence_id)
);

-- Notification centre (FE-CAN-164)
CREATE TABLE g2_notifications (
  id          TEXT PRIMARY KEY,
  student_ref TEXT NOT NULL,
  kind        TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  link        TEXT,
  dedupe_key  TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL,
  read_at     TIMESTAMPTZ,
  UNIQUE (student_ref, dedupe_key)
);
CREATE INDEX idx_g2_notifications ON g2_notifications (student_ref, created_at);

-- Trusted-person contact (FE-CAN-166)
CREATE TABLE g2_emergency_contacts (
  student_ref  TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL,
  name         TEXT NOT NULL,
  relationship TEXT NOT NULL,
  phone        TEXT NOT NULL,
  email        TEXT,
  consent      INTEGER NOT NULL,
  consent_at   TIMESTAMPTZ NOT NULL,
  updated_at   TIMESTAMPTZ NOT NULL
);
CREATE TABLE g2_emergency_contact_reads (
  id          TEXT PRIMARY KEY,
  student_ref TEXT NOT NULL,
  session_id  TEXT NOT NULL,
  actor       TEXT NOT NULL,
  reason      TEXT NOT NULL,
  at          TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_g2_emergency_contact_reads ON g2_emergency_contact_reads (student_ref, at);

-- Data package downloads (FE-CAN-157)
CREATE TABLE g2_data_downloads (
  id          TEXT PRIMARY KEY,
  student_ref TEXT NOT NULL,
  sha256      TEXT NOT NULL,
  bytes       INTEGER NOT NULL,
  sections    JSONB NOT NULL,
  at          TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_g2_data_downloads ON g2_data_downloads (student_ref, at);
