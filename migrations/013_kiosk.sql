-- Batch K1: enterprise proctoring kiosk back end (PR001 to PR028). Additive only: no existing table is altered. Every table is prefixed kiosk_.

-- One row per launch link handed to a candidate. Only a hash of the one-time token is stored.
CREATE TABLE kiosk_tickets (
  id           TEXT PRIMARY KEY,
  session_id   TEXT NOT NULL,
  student_ref  TEXT NOT NULL,
  exam_id      TEXT NOT NULL,
  token_hash   TEXT NOT NULL UNIQUE,
  ticket_hash  TEXT,
  created_at   TIMESTAMPTZ NOT NULL,
  expires_at   TIMESTAMPTZ NOT NULL,
  redeemed_at  TIMESTAMPTZ,
  instance_id  TEXT,
  started_at   TIMESTAMPTZ
);
CREATE INDEX idx_kiosk_tickets_session ON kiosk_tickets (session_id);

-- Every kiosk process that ever authenticated for a session (a crash and relaunch creates a second row).
CREATE TABLE kiosk_instances (
  id           TEXT PRIMARY KEY,
  session_id   TEXT NOT NULL,
  instance_id  TEXT NOT NULL,
  ordinal      INTEGER NOT NULL,
  fingerprint  TEXT,
  version      TEXT,
  platform     TEXT,
  arch         TEXT,
  capabilities JSONB,
  log_key_ref  TEXT NOT NULL,
  renew_ref    TEXT NOT NULL,
  first_seen_at TIMESTAMPTZ NOT NULL,
  last_seen_at  TIMESTAMPTZ NOT NULL,
  ended_at      TIMESTAMPTZ,
  end_reason    TEXT,
  UNIQUE (session_id, instance_id)
);

-- Pre-flight reports as the kiosk measured them, kept with the server's verdict.
CREATE TABLE kiosk_preflight_reports (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL,
  instance_id TEXT NOT NULL,
  report      JSONB NOT NULL,
  verdict     JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_kiosk_preflight_session ON kiosk_preflight_reports (session_id);

-- Where each hash-chained kiosk log stands on the server. A break is recorded once and never cleared.
CREATE TABLE kiosk_chain_heads (
  session_id    TEXT NOT NULL,
  instance_id   TEXT NOT NULL,
  last_seq      INTEGER NOT NULL,
  last_hash     TEXT NOT NULL,
  records       INTEGER NOT NULL DEFAULT 0,
  broken_at     INTEGER,
  broken_reason TEXT,
  updated_at    TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (session_id, instance_id)
);

-- Compact per-record proof so the stored chain can be re-verified later without the payloads.
CREATE TABLE kiosk_chain_records (
  session_id  TEXT NOT NULL,
  instance_id TEXT NOT NULL,
  seq         INTEGER NOT NULL,
  hash        TEXT NOT NULL,
  prev_hash   TEXT NOT NULL,
  type        TEXT NOT NULL,
  severity    TEXT NOT NULL,
  digest      TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (session_id, instance_id, seq)
);

-- Exit tokens that were issued. A token can be used once.
CREATE TABLE kiosk_exit_tokens (
  jti         TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL,
  instance_id TEXT,
  reason      TEXT NOT NULL,
  issued_by   TEXT NOT NULL,
  issued_at   TIMESTAMPTZ NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ
);
CREATE INDEX idx_kiosk_exit_session ON kiosk_exit_tokens (session_id);

-- Supervisor PIN per exam: a salted hash, never the PIN.
CREATE TABLE kiosk_exam_pins (
  exam_id    TEXT PRIMARY KEY,
  salt       TEXT NOT NULL,
  pin_hash   TEXT NOT NULL,
  created_by TEXT NOT NULL,
  rotated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE kiosk_pin_attempts (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  ok         INTEGER NOT NULL,
  at         TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_kiosk_pin_attempts_session ON kiosk_pin_attempts (session_id, at);

-- Signed remote commands from invigilators, delivered by WebSocket or poll, acknowledged by the kiosk.
CREATE TABLE kiosk_commands (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL,
  seq         INTEGER NOT NULL,
  cmd         TEXT NOT NULL,
  params      JSONB NOT NULL,
  issued_by   TEXT NOT NULL,
  issued_at   TIMESTAMPTZ NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  doc         JSONB NOT NULL,
  acked_at    TIMESTAMPTZ,
  ack         JSONB,
  UNIQUE (session_id, seq)
);

-- Versioned prohibited-application list that extends the list built into the kiosk.
CREATE TABLE kiosk_blocklist_versions (
  version    INTEGER PRIMARY KEY,
  entries    JSONB NOT NULL,
  note       TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

-- Kiosk releases the updater may offer. The manifest handed out is signed on demand.
CREATE TABLE kiosk_releases (
  id          TEXT PRIMARY KEY,
  platform    TEXT NOT NULL,
  arch        TEXT NOT NULL,
  version     TEXT NOT NULL,
  url         TEXT NOT NULL,
  sha256      TEXT NOT NULL,
  size        INTEGER NOT NULL,
  mandatory   INTEGER NOT NULL DEFAULT 0,
  min_version TEXT,
  notes       TEXT,
  published   INTEGER NOT NULL DEFAULT 0,
  created_by  TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL,
  UNIQUE (platform, arch, version)
);

-- Per-exam kiosk policy overrides layered on the frozen session policy.
CREATE TABLE kiosk_policy_overrides (
  exam_id    TEXT PRIMARY KEY,
  policy     JSONB NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- Alerts from the companion watchdog when the kiosk stopped without a valid exit.
CREATE TABLE kiosk_watchdog_alerts (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL,
  instance_id TEXT,
  reason      TEXT NOT NULL,
  detail      JSONB,
  received_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_kiosk_watchdog_session ON kiosk_watchdog_alerts (session_id);
