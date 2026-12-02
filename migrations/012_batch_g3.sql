-- Batch G3: invigilator and supervisor live desk depth (FE-DSK-201 to FE-DSK-269).
-- Additive only: no existing table is altered. Every table is prefixed g3_.

-- Per-person desk preferences: board density, sound and flash, default sort, wall tile quality (FE-DSK-201, 203, 206, 249)
CREATE TABLE g3_desk_prefs (
  owner        TEXT PRIMARY KEY,
  density      TEXT NOT NULL DEFAULT 'comfortable' CHECK (density IN ('compact','comfortable','large')),
  sound        INTEGER NOT NULL DEFAULT 0,
  flash        INTEGER NOT NULL DEFAULT 1,
  sort_key     TEXT NOT NULL DEFAULT 'priority' CHECK (sort_key IN ('priority','time_left','candidate')),
  sort_dir     TEXT NOT NULL DEFAULT 'asc' CHECK (sort_dir IN ('asc','desc')),
  default_view TEXT,
  wall_quality JSONB NOT NULL DEFAULT '{}',
  updated_at   TIMESTAMPTZ NOT NULL
);

-- Saved board views per person (FE-DSK-205)
CREATE TABLE g3_saved_views (
  id         TEXT PRIMARY KEY,
  owner      TEXT NOT NULL,
  name       TEXT NOT NULL,
  config     JSONB NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  UNIQUE (owner, name)
);
CREATE INDEX idx_g3_saved_views_owner ON g3_saved_views (owner);

-- What a person has already been alerted to on the board, so a new red tile is announced once (FE-DSK-206)
CREATE TABLE g3_attention_seen (
  owner      TEXT NOT NULL,
  session_id TEXT NOT NULL,
  band       TEXT NOT NULL,
  seen_at    TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (owner, session_id)
);

-- Staff contact with candidates who are late (FE-DSK-209)
CREATE TABLE g3_late_contacts (
  id          TEXT PRIMARY KEY,
  exam_id     TEXT NOT NULL,
  student_ref TEXT NOT NULL,
  actor       TEXT NOT NULL,
  outcome     TEXT NOT NULL CHECK (outcome IN ('reached','no_answer','on_the_way','will_not_attend','technical_problem')),
  note        TEXT,
  at          TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_g3_late_contacts ON g3_late_contacts (exam_id, student_ref, at);

-- Bulk admit batches from the waiting room (FE-DSK-210)
CREATE TABLE g3_bulk_admits (
  id        TEXT PRIMARY KEY,
  exam_id   TEXT,
  actor     TEXT NOT NULL,
  requested INTEGER NOT NULL,
  admitted  INTEGER NOT NULL,
  skipped   INTEGER NOT NULL,
  results   JSONB NOT NULL,
  reason    TEXT NOT NULL,
  at        TIMESTAMPTZ NOT NULL
);

-- Reason-gated live views of a candidate's screen or second camera (FE-DSK-217, 218)
CREATE TABLE g3_live_views (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  actor      TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('screen','secondary')),
  reason     TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  ended_at   TIMESTAMPTZ
);
CREATE INDEX idx_g3_live_views ON g3_live_views (session_id, started_at);

-- Reason given before evidence was opened (FE-DSK-216)
CREATE TABLE g3_evidence_gates (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL,
  evidence_id TEXT NOT NULL,
  actor       TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  note        TEXT,
  at          TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_g3_evidence_gates ON g3_evidence_gates (session_id, at);

-- Bookmark notes and tags (FE-DSK-221, 222)
CREATE TABLE g3_bookmark_notes (
  bookmark_id TEXT PRIMARY KEY,
  note        TEXT NOT NULL,
  tag         TEXT,
  updated_at  TIMESTAMPTZ NOT NULL
);

-- Mentions inside session notes (FE-DSK-223)
CREATE TABLE g3_note_mentions (
  id         TEXT PRIMARY KEY,
  note_id    TEXT NOT NULL,
  session_id TEXT NOT NULL,
  author     TEXT NOT NULL,
  mentioned  TEXT NOT NULL,
  read_at    TIMESTAMPTZ,
  at         TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_g3_note_mentions ON g3_note_mentions (mentioned, read_at);

-- Checklist ticks and unticks with reasons (FE-DSK-224)
CREATE TABLE g3_checklist_log (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  item       TEXT NOT NULL,
  action     TEXT NOT NULL CHECK (action IN ('tick','untick')),
  actor      TEXT NOT NULL,
  reason     TEXT,
  at         TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_g3_checklist_log ON g3_checklist_log (session_id, at);

-- Pause decisions with the guidance that was on screen (FE-DSK-225)
CREATE TABLE g3_pause_decisions (
  id          TEXT PRIMARY KEY,
  request_id  TEXT NOT NULL,
  session_id  TEXT NOT NULL,
  actor       TEXT NOT NULL,
  decision    TEXT NOT NULL CHECK (decision IN ('approved','denied')),
  quick_reason TEXT,
  advisory    JSONB NOT NULL,
  at          TIMESTAMPTZ NOT NULL
);

-- Resumes with the time credit that was shown (FE-DSK-226)
CREATE TABLE g3_resume_log (
  id           TEXT PRIMARY KEY,
  session_id   TEXT NOT NULL,
  actor        TEXT NOT NULL,
  paused_ms    INTEGER NOT NULL,
  new_deadline TIMESTAMPTZ,
  reason       TEXT NOT NULL,
  at           TIMESTAMPTZ NOT NULL
);

-- Escalation category (FE-DSK-227) and outcome code (FE-DSK-254)
CREATE TABLE g3_escalation_meta (
  escalation_id TEXT PRIMARY KEY,
  category      TEXT NOT NULL,
  at            TIMESTAMPTZ NOT NULL
);
CREATE TABLE g3_escalation_outcomes (
  escalation_id TEXT PRIMARY KEY,
  outcome_code  TEXT NOT NULL,
  note          TEXT NOT NULL,
  actor         TEXT NOT NULL,
  at            TIMESTAMPTZ NOT NULL
);

-- Incidents raised from a moment on the timeline (FE-DSK-228)
CREATE TABLE g3_incident_moments (
  id          TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL,
  session_id  TEXT NOT NULL,
  event_ids   JSONB NOT NULL,
  actor       TEXT NOT NULL,
  at          TIMESTAMPTZ NOT NULL
);

-- Alert snoozes (FE-DSK-232)
CREATE TABLE g3_alert_snoozes (
  id         TEXT PRIMARY KEY,
  alert_id   TEXT NOT NULL,
  session_id TEXT NOT NULL,
  actor      TEXT NOT NULL,
  until_at   TIMESTAMPTZ NOT NULL,
  reason     TEXT NOT NULL,
  ended_at   TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_g3_alert_snoozes ON g3_alert_snoozes (alert_id, ended_at);

-- One cause, many candidates (FE-DSK-234)
CREATE TABLE g3_interruption_groups (
  id          TEXT PRIMARY KEY,
  exam_id     TEXT NOT NULL,
  kind        TEXT NOT NULL,
  cause       TEXT NOT NULL,
  note        TEXT,
  actor       TEXT NOT NULL,
  started_at  TIMESTAMPTZ NOT NULL,
  ended_at    TIMESTAMPTZ,
  member_count INTEGER NOT NULL
);
CREATE TABLE g3_interruption_group_members (
  group_id        TEXT NOT NULL,
  session_id      TEXT NOT NULL,
  interruption_id TEXT NOT NULL,
  PRIMARY KEY (group_id, session_id)
);

-- Answer template use (FE-DSK-238)
CREATE TABLE g3_answer_uses (
  id           TEXT PRIMARY KEY,
  template_key TEXT NOT NULL,
  thread_id    TEXT NOT NULL,
  actor        TEXT NOT NULL,
  lang         TEXT NOT NULL,
  edited       INTEGER NOT NULL,
  at           TIMESTAMPTZ NOT NULL
);

-- Handover notes with read and accept by the next person (FE-DSK-242)
CREATE TABLE g3_handovers (
  id           TEXT PRIMARY KEY,
  from_user    TEXT NOT NULL,
  to_user      TEXT NOT NULL,
  exam_id      TEXT,
  note         TEXT NOT NULL,
  session_ids  JSONB NOT NULL,
  open_alerts  INTEGER NOT NULL,
  pending_pause INTEGER NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL,
  read_at      TIMESTAMPTZ,
  accepted_at  TIMESTAMPTZ,
  accept_note  TEXT
);
CREATE INDEX idx_g3_handovers_to ON g3_handovers (to_user, accepted_at);

-- Re-assignment of sessions between invigilators (FE-DSK-257)
CREATE TABLE g3_reassignments (
  id          TEXT PRIMARY KEY,
  exam_id     TEXT,
  from_user   TEXT NOT NULL,
  to_user     TEXT NOT NULL,
  session_ids JSONB NOT NULL,
  reason      TEXT NOT NULL,
  actor       TEXT NOT NULL,
  at          TIMESTAMPTZ NOT NULL
);

-- Reviews of whether an intervention was proportionate (FE-DSK-260)
CREATE TABLE g3_intervention_reviews (
  id          TEXT PRIMARY KEY,
  source_kind TEXT NOT NULL,
  source_id   TEXT NOT NULL,
  session_id  TEXT NOT NULL,
  reviewer    TEXT NOT NULL,
  verdict     TEXT NOT NULL CHECK (verdict IN ('proportionate','too_strong','too_weak','needs_discussion')),
  note        TEXT NOT NULL,
  factors     JSONB NOT NULL,
  at          TIMESTAMPTZ NOT NULL,
  UNIQUE (source_kind, source_id)
);

-- Pre-checks before a finding is saved (FE-DSK-262)
CREATE TABLE g3_finding_prechecks (
  id          TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL,
  actor       TEXT NOT NULL,
  finding     TEXT NOT NULL,
  ok          INTEGER NOT NULL,
  problems    JSONB NOT NULL,
  at          TIMESTAMPTZ NOT NULL
);

-- End-of-exam supervisor sign-off (FE-DSK-264)
CREATE TABLE g3_exam_signoffs (
  id      TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL UNIQUE,
  actor   TEXT NOT NULL,
  checks  JSONB NOT NULL,
  waived  JSONB NOT NULL,
  note    TEXT,
  at      TIMESTAMPTZ NOT NULL
);

-- Break cover for the desk (FE-DSK-266)
CREATE TABLE g3_cover_slots (
  id          TEXT PRIMARY KEY,
  exam_id     TEXT NOT NULL,
  invigilator TEXT NOT NULL,
  starts_at   TIMESTAMPTZ NOT NULL,
  ends_at     TIMESTAMPTZ NOT NULL,
  cover_by    TEXT,
  status      TEXT NOT NULL CHECK (status IN ('planned','covered','taken','cancelled')),
  created_by  TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_g3_cover_slots ON g3_cover_slots (exam_id, starts_at);

-- Messages to every candidate in an exam (FE-DSK-267)
CREATE TABLE g3_broadcasts (
  id         TEXT PRIMARY KEY,
  exam_id    TEXT NOT NULL,
  actor      TEXT NOT NULL,
  subject    TEXT NOT NULL,
  body       TEXT NOT NULL,
  recipients INTEGER NOT NULL,
  delivered  INTEGER NOT NULL,
  at         TIMESTAMPTZ NOT NULL
);
CREATE TABLE g3_broadcast_deliveries (
  broadcast_id TEXT NOT NULL,
  session_id   TEXT NOT NULL,
  thread_id    TEXT NOT NULL,
  PRIMARY KEY (broadcast_id, session_id)
);

-- Team-lead practice scenarios (FE-DSK-268)
CREATE TABLE g3_scenario_attempts (
  id           TEXT PRIMARY KEY,
  owner        TEXT NOT NULL,
  scenario_key TEXT NOT NULL,
  answers      JSONB NOT NULL,
  score        INTEGER NOT NULL,
  max_score    INTEGER NOT NULL,
  at           TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_g3_scenario_attempts ON g3_scenario_attempts (owner, scenario_key, at);

-- Post-exam desk report (FE-DSK-269)
CREATE TABLE g3_desk_reports (
  id         TEXT PRIMARY KEY,
  exam_id    TEXT NOT NULL,
  actor      TEXT NOT NULL,
  numbers    JSONB NOT NULL,
  notes      TEXT,
  status     TEXT NOT NULL CHECK (status IN ('draft','filed')),
  created_at TIMESTAMPTZ NOT NULL,
  filed_at   TIMESTAMPTZ
);
CREATE INDEX idx_g3_desk_reports ON g3_desk_reports (exam_id, created_at);

-- Sessions a person has chosen to keep an eye on. They stay at the top of that person's board (FE-DSK-270)
CREATE TABLE g3_pins (
  owner      TEXT NOT NULL,
  session_id TEXT NOT NULL,
  note       TEXT,
  pinned_at  TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (owner, session_id)
);
