-- MEASUR Proctoring subsystem — initial schema (PostgreSQL 13+)
-- Conventions:
--   * IDs are application-generated UUID strings (no DB defaults, so the same code runs on tests).
--   * Timestamps are written by the application (server clock) as ISO-8601 strings.
--   * Student identity is stored ONLY as an opaque `student_ref` pointing at the portal's record (PRO-INTG-011).
--   * Lines starting with "--@sqlite " are comments in PostgreSQL; the test harness un-comments them.

-- ───────────────────────── Portal mirror (fed by PRO-INTG-002 / PRO-INTG-003) ─────────────────────────
CREATE TABLE portal_exams (
  exam_id          TEXT PRIMARY KEY,
  institution_id   TEXT NOT NULL,
  title            TEXT NOT NULL,
  department_ref   TEXT,
  course_ref       TEXT,
  profile          TEXT NOT NULL DEFAULT 'continuous_assessment',
  opens_at         TIMESTAMPTZ NOT NULL,
  closes_at        TIMESTAMPTZ NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  attempt_limit    INTEGER NOT NULL DEFAULT 1 CHECK (attempt_limit > 0),
  status           TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('draft','scheduled','open','closed','cancelled')),
  synced_at        TIMESTAMPTZ NOT NULL
);

CREATE TABLE portal_roster (
  exam_id          TEXT NOT NULL REFERENCES portal_exams(exam_id) ON DELETE CASCADE,
  student_ref      TEXT NOT NULL,
  enrolment_status TEXT NOT NULL DEFAULT 'enrolled' CHECK (enrolment_status IN ('enrolled','suspended','withdrawn')),
  extra_minutes    INTEGER NOT NULL DEFAULT 0 CHECK (extra_minutes >= 0),
  PRIMARY KEY (exam_id, student_ref)
);

CREATE TABLE portal_exam_questions (
  exam_id      TEXT NOT NULL REFERENCES portal_exams(exam_id) ON DELETE CASCADE,
  question_ref TEXT NOT NULL,
  position     INTEGER NOT NULL,
  PRIMARY KEY (exam_id, question_ref)
);

-- ───────────────────────── Policies ─────────────────────────
CREATE TABLE proctoring_policies (
  id              TEXT PRIMARY KEY,
  institution_id  TEXT NOT NULL,
  scope_level     TEXT NOT NULL CHECK (scope_level IN ('institution','department','course','exam','candidate')),
  scope_ref       TEXT NOT NULL,
  name            TEXT NOT NULL,
  settings        JSONB NOT NULL,
  locked_keys     JSONB NOT NULL,
  approved_exceptions JSONB NOT NULL,
  current_version INTEGER NOT NULL,
  created_by      TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL,
  updated_at      TIMESTAMPTZ NOT NULL,
  UNIQUE (institution_id, scope_level, scope_ref)
);

CREATE TABLE proctoring_policy_versions (
  id          TEXT PRIMARY KEY,
  policy_id   TEXT NOT NULL REFERENCES proctoring_policies(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL,
  settings    JSONB NOT NULL,
  locked_keys JSONB NOT NULL,
  approved_exceptions JSONB NOT NULL,
  change_note TEXT,
  created_by  TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL,
  UNIQUE (policy_id, version)
);

-- ───────────────────────── Sessions & devices ─────────────────────────
CREATE TABLE proctoring_sessions (
  id                  TEXT PRIMARY KEY,
  institution_id      TEXT NOT NULL,
  exam_id             TEXT NOT NULL REFERENCES portal_exams(exam_id),
  student_ref         TEXT NOT NULL,
  attempt_no          INTEGER NOT NULL,
  state               TEXT NOT NULL CHECK (state IN ('waiting','admitted','active','paused','locked','disconnected','submitted','closed','abandoned','terminated')),
  profile             TEXT NOT NULL,
  policy_snapshot     JSONB NOT NULL,
  policy_hash         TEXT NOT NULL,
  policy_sources      JSONB NOT NULL,
  primary_device_id   TEXT,
  client_ip           TEXT,
  user_agent          TEXT,
  preflight           JSONB,
  admitted_at         TIMESTAMPTZ,
  started_at          TIMESTAMPTZ,
  deadline_at         TIMESTAMPTZ,
  paused_at           TIMESTAMPTZ,
  paused_total_ms     INTEGER NOT NULL DEFAULT 0,
  pause_count         INTEGER NOT NULL DEFAULT 0,
  extra_minutes       INTEGER NOT NULL DEFAULT 0,
  submitted_at        TIMESTAMPTZ,
  closed_at           TIMESTAMPTZ,
  lock_reason         TEXT,
  last_heartbeat_at   TIMESTAMPTZ,
  hb_counter          INTEGER NOT NULL DEFAULT 0,
  last_request_counter INTEGER NOT NULL DEFAULT 0,
  token_epoch         INTEGER NOT NULL DEFAULT 1,
  risk_score          DOUBLE PRECISION NOT NULL DEFAULT 0,
  risk_breakdown      JSONB,
  created_at          TIMESTAMPTZ NOT NULL,
  updated_at          TIMESTAMPTZ NOT NULL,
  UNIQUE (exam_id, student_ref, attempt_no)
);
CREATE INDEX idx_sessions_exam_state ON proctoring_sessions (exam_id, state);
CREATE INDEX idx_sessions_student ON proctoring_sessions (student_ref);

CREATE TABLE proctoring_devices (
  id               TEXT PRIMARY KEY,
  session_id       TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  role             TEXT NOT NULL CHECK (role IN ('primary','secondary_camera','companion')),
  fingerprint_hash TEXT NOT NULL,
  label            TEXT,
  kind             TEXT,
  status           TEXT NOT NULL CHECK (status IN ('active','replaced','disconnected','revoked')),
  replaced_by      TEXT,
  bound_at         TIMESTAMPTZ NOT NULL,
  ended_at         TIMESTAMPTZ,
  last_request_counter INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_devices_session ON proctoring_devices (session_id, role, status);

CREATE TABLE proctoring_device_pairings (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  role        TEXT NOT NULL CHECK (role IN ('secondary_camera','companion')),
  expires_at  TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  device_id   TEXT,
  created_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_pairings_session ON proctoring_device_pairings (session_id);

CREATE TABLE proctoring_streams (
  id            TEXT PRIMARY KEY,
  session_id    TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('primary_cam','secondary_cam','mic','screen')),
  device_id     TEXT,
  state         TEXT NOT NULL CHECK (state IN ('expected','live','lost','ended')),
  started_at    TIMESTAMPTZ,
  last_frame_at TIMESTAMPTZ,
  lost_since    TIMESTAMPTZ,
  last_metrics  JSONB,
  bytes_total   BIGINT NOT NULL DEFAULT 0,
  UNIQUE (session_id, kind)
);

-- ───────────────────────── Events, alerts ─────────────────────────
CREATE TABLE proctoring_events (
  id            TEXT PRIMARY KEY,
  session_id    TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  seq           INTEGER NOT NULL,
  client_key    TEXT,
  type          TEXT NOT NULL,
  category      TEXT NOT NULL CHECK (category IN ('technical','informational','review','integrity','ai')),
  severity      TEXT NOT NULL CHECK (severity IN ('info','low','medium','high','critical')),
  source        TEXT NOT NULL,
  payload       JSONB NOT NULL,
  confidence    DOUBLE PRECISION,
  model_ref     JSONB,
  occurred_at   TIMESTAMPTZ NOT NULL,
  client_ts     TIMESTAMPTZ,
  policy_hash   TEXT NOT NULL,
  prev_hash     TEXT NOT NULL,
  hash          TEXT NOT NULL,
  UNIQUE (session_id, seq),
  UNIQUE (session_id, client_key)
);
CREATE INDEX idx_events_session_time ON proctoring_events (session_id, occurred_at);
CREATE INDEX idx_events_type ON proctoring_events (type);

CREATE TABLE proctoring_alerts (
  id           TEXT PRIMARY KEY,
  session_id   TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  rule_id      TEXT NOT NULL,
  dedupe_key   TEXT NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('technical','ai_indicator','review')),
  severity     TEXT NOT NULL CHECK (severity IN ('info','low','medium','high','critical')),
  title        TEXT NOT NULL,
  explanation  JSONB NOT NULL,
  confidence   DOUBLE PRECISION,
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','acknowledged','dismissed','irrelevant','inconclusive','investigate')),
  created_at   TIMESTAMPTZ NOT NULL,
  resolved_by  TEXT,
  resolved_at  TIMESTAMPTZ,
  resolution_note TEXT,
  UNIQUE (session_id, dedupe_key)
);
CREATE INDEX idx_alerts_session_status ON proctoring_alerts (session_id, status);

-- ───────────────────────── Evidence ─────────────────────────
CREATE TABLE proctoring_evidence (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL REFERENCES proctoring_sessions(id),
  kind            TEXT NOT NULL CHECK (kind IN ('snapshot','recording','audio','screen','identity_image','log_export','note')),
  source          TEXT NOT NULL,
  mime            TEXT NOT NULL,
  expected_bytes  BIGINT NOT NULL,
  received_bytes  BIGINT NOT NULL DEFAULT 0,
  size_bytes      BIGINT,
  sha256          TEXT,
  declared_sha256 TEXT,
  storage_key     TEXT NOT NULL,
  enc_key_id      TEXT,
  wrapped_dek     TEXT,
  iv              TEXT,
  auth_tag        TEXT,
  state           TEXT NOT NULL CHECK (state IN ('uploading','sealed','deleted','delete_failed')),
  captured_at     TIMESTAMPTZ NOT NULL,
  event_id        TEXT,
  policy_hash     TEXT NOT NULL,
  retention_class TEXT NOT NULL,
  retention_until TIMESTAMPTZ NOT NULL,
  legal_hold      INTEGER NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL,
  deleted_at      TIMESTAMPTZ,
  deletion_proof  TEXT
);
CREATE INDEX idx_evidence_session ON proctoring_evidence (session_id, state);
CREATE INDEX idx_evidence_retention ON proctoring_evidence (state, retention_until);

CREATE TABLE proctoring_evidence_access_logs (
  id          TEXT PRIMARY KEY,
  evidence_id TEXT NOT NULL REFERENCES proctoring_evidence(id),
  actor       TEXT NOT NULL,
  role        TEXT NOT NULL,
  action      TEXT NOT NULL,
  purpose     TEXT,
  allowed     INTEGER NOT NULL,
  ip          TEXT,
  at          TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_evidence_access_evidence ON proctoring_evidence_access_logs (evidence_id, at);

CREATE TABLE legal_holds (
  id             TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL,
  scope_type     TEXT NOT NULL CHECK (scope_type IN ('session','evidence','incident')),
  scope_ref      TEXT NOT NULL,
  authority_ref  TEXT NOT NULL,
  reason         TEXT NOT NULL,
  placed_by      TEXT NOT NULL,
  placed_at      TIMESTAMPTZ NOT NULL,
  released_at    TIMESTAMPTZ,
  released_by    TEXT
);
CREATE INDEX idx_holds_scope ON legal_holds (scope_type, scope_ref);

CREATE TABLE bookmarks (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  author      TEXT NOT NULL,
  event_id    TEXT,
  evidence_id TEXT,
  offset_ms   INTEGER,
  label       TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL
);

-- ───────────────────────── Incidents (human review) ─────────────────────────
CREATE TABLE proctoring_incidents (
  id             TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL,
  session_id     TEXT NOT NULL REFERENCES proctoring_sessions(id),
  case_no        TEXT NOT NULL UNIQUE,
  classification TEXT NOT NULL CHECK (classification IN ('technical','integrity_concern')),
  status         TEXT NOT NULL CHECK (status IN ('open','assigned','under_review','awaiting_candidate','finding_recorded','escalated','closed','appealed')),
  assignee       TEXT,
  opened_by      TEXT NOT NULL,
  summary        TEXT NOT NULL,
  finding        TEXT CHECK (finding IN ('substantiated','unsubstantiated','inconclusive','technically_invalid')),
  explanation_due_at TIMESTAMPTZ,
  appeal_due_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL,
  updated_at     TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_incidents_session ON proctoring_incidents (session_id);
CREATE INDEX idx_incidents_assignee ON proctoring_incidents (assignee, status);

CREATE TABLE incident_links (
  incident_id TEXT NOT NULL REFERENCES proctoring_incidents(id) ON DELETE CASCADE,
  ref_type    TEXT NOT NULL CHECK (ref_type IN ('event','alert','evidence')),
  ref_id      TEXT NOT NULL,
  PRIMARY KEY (incident_id, ref_type, ref_id)
);

CREATE TABLE proctoring_incident_reviews (
  id          TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES proctoring_incidents(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('finding','explanation','decision','appeal','appeal_outcome','escalation','assignment','status')),
  actor       TEXT NOT NULL,
  actor_role  TEXT NOT NULL,
  outcome     TEXT,
  rationale   TEXT,
  data        JSONB,
  created_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_reviews_incident ON proctoring_incident_reviews (incident_id, created_at);

-- ───────────────────────── Candidate answers ─────────────────────────
CREATE TABLE proctoring_candidate_responses (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  question_ref    TEXT NOT NULL,
  answer          JSONB NOT NULL,
  revision        INTEGER NOT NULL,
  client_ts       TIMESTAMPTZ,
  idempotency_key TEXT,
  saved_at        TIMESTAMPTZ NOT NULL,
  UNIQUE (session_id, question_ref, revision),
  UNIQUE (session_id, idempotency_key)
);

CREATE TABLE proctoring_submissions (
  session_id   TEXT PRIMARY KEY REFERENCES proctoring_sessions(id),
  answers_hash TEXT NOT NULL,
  answer_count INTEGER NOT NULL,
  receipt_code TEXT NOT NULL UNIQUE,
  reason       TEXT NOT NULL CHECK (reason IN ('candidate','deadline','invigilator','emergency')),
  submitted_at TIMESTAMPTZ NOT NULL
);

-- ───────────────────────── Accommodations ─────────────────────────
CREATE TABLE proctoring_accommodations (
  id             TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL,
  student_ref    TEXT NOT NULL,
  exam_id        TEXT,
  kind           TEXT NOT NULL,
  params         JSONB NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('pending','approved','revoked')),
  valid_from     TIMESTAMPTZ,
  valid_to       TIMESTAMPTZ,
  requested_by   TEXT NOT NULL,
  approved_by    TEXT,
  created_at     TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_accommodations_student ON proctoring_accommodations (student_ref, status);

-- ───────────────────────── Session workflow tables ─────────────────────────
CREATE TABLE consents (
  id            TEXT PRIMARY KEY,
  session_id    TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  notice_version TEXT NOT NULL,
  notice_hash   TEXT NOT NULL,
  lawful_basis  TEXT NOT NULL,
  locale        TEXT NOT NULL,
  acknowledgements JSONB NOT NULL,
  accepted_at   TIMESTAMPTZ NOT NULL,
  ip            TEXT,
  UNIQUE (session_id, notice_hash)
);

CREATE TABLE identity_checks (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  method      TEXT NOT NULL CHECK (method IN ('roster','photo_review','live_review','manual_fallback','alternative')),
  status      TEXT NOT NULL CHECK (status IN ('pending','passed','failed','manual_passed','appealed')),
  evidence_id TEXT,
  doc_hash    TEXT,
  reviewer    TEXT,
  notes       TEXT,
  created_at  TIMESTAMPTZ NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_identity_session ON identity_checks (session_id);
CREATE INDEX idx_identity_dochash ON identity_checks (doc_hash);

CREATE TABLE stepup_challenges (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  status     TEXT NOT NULL CHECK (status IN ('pending','passed','failed','expired')),
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE pause_requests (
  id           TEXT PRIMARY KEY,
  session_id   TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('technical','accessibility','welfare')),
  reason       TEXT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('pending','approved','denied')),
  requested_at TIMESTAMPTZ NOT NULL,
  decided_by   TEXT,
  decided_at   TIMESTAMPTZ,
  decision_note TEXT
);

CREATE TABLE session_interruptions (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  started_at  TIMESTAMPTZ NOT NULL,
  ended_at    TIMESTAMPTZ,
  duration_ms INTEGER,
  action_taken TEXT,
  recorded_by TEXT NOT NULL
);

CREATE TABLE warnings (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  template_key    TEXT NOT NULL,
  message         TEXT NOT NULL,
  severity        TEXT NOT NULL,
  sent_by         TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL,
  acknowledged_at TIMESTAMPTZ
);

CREATE TABLE invigilator_assignments (
  id           TEXT PRIMARY KEY,
  exam_id      TEXT NOT NULL REFERENCES portal_exams(exam_id),
  session_id   TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  invigilator  TEXT NOT NULL,
  assigned_by  TEXT NOT NULL,
  assigned_at  TIMESTAMPTZ NOT NULL,
  ended_at     TIMESTAMPTZ,
  handover_note TEXT
);
CREATE INDEX idx_assign_inv ON invigilator_assignments (invigilator, ended_at);
CREATE INDEX idx_assign_session ON invigilator_assignments (session_id, ended_at);

CREATE TABLE invigilator_notes (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES proctoring_sessions(id) ON DELETE CASCADE,
  author     TEXT NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('private','staff')),
  body       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE privacy_requests (
  id             TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL,
  student_ref    TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('access','correction','erasure')),
  status         TEXT NOT NULL CHECK (status IN ('received','in_progress','fulfilled','refused')),
  detail         TEXT,
  due_at         TIMESTAMPTZ NOT NULL,
  handled_by     TEXT,
  outcome        TEXT,
  created_at     TIMESTAMPTZ NOT NULL,
  closed_at      TIMESTAMPTZ
);

-- ───────────────────────── Platform tables ─────────────────────────
CREATE TABLE proctoring_audit_logs (
  id          TEXT PRIMARY KEY,
  seq         INTEGER NOT NULL UNIQUE,
  actor       TEXT NOT NULL,
  actor_role  TEXT NOT NULL,
  action      TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id   TEXT NOT NULL,
  details     JSONB NOT NULL,
  at          TIMESTAMPTZ NOT NULL,
  prev_hash   TEXT NOT NULL,
  hash        TEXT NOT NULL
);
CREATE INDEX idx_audit_target ON proctoring_audit_logs (target_type, target_id);

CREATE TABLE proctoring_service_health (
  id         TEXT PRIMARY KEY,
  service    TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('ok','degraded','down')),
  detail     JSONB,
  latency_ms INTEGER,
  checked_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_health_service ON proctoring_service_health (service, checked_at);

CREATE TABLE integration_outbox (
  id              TEXT PRIMARY KEY,
  kind            TEXT NOT NULL CHECK (kind IN ('webhook','notification','ticket')),
  target          TEXT NOT NULL,
  payload         JSONB NOT NULL,
  signature       TEXT,
  status          TEXT NOT NULL CHECK (status IN ('pending','delivered','failed','dead')),
  attempts        INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL,
  last_error      TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at      TIMESTAMPTZ NOT NULL,
  delivered_at    TIMESTAMPTZ
);
CREATE INDEX idx_outbox_due ON integration_outbox (status, next_attempt_at);

CREATE TABLE seb_config_registry (
  id           TEXT PRIMARY KEY,
  exam_id      TEXT NOT NULL REFERENCES portal_exams(exam_id) ON DELETE CASCADE,
  key_kind     TEXT NOT NULL CHECK (key_kind IN ('browser_exam_key','config_key')),
  key_hex      TEXT NOT NULL,
  label        TEXT,
  status       TEXT NOT NULL CHECK (status IN ('active','obsolete','revoked')),
  registered_by TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL,
  UNIQUE (exam_id, key_kind, key_hex)
);

CREATE TABLE rollout_flags (
  feature_code TEXT NOT NULL,
  institution_id TEXT NOT NULL,
  mode         TEXT NOT NULL CHECK (mode IN ('off','cohort','on')),
  cohort       JSONB NOT NULL,
  updated_by   TEXT NOT NULL,
  updated_at   TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (feature_code, institution_id)
);

CREATE TABLE ops_alerts (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,
  dedupe_key  TEXT NOT NULL,
  detail      JSONB NOT NULL,
  state       TEXT NOT NULL CHECK (state IN ('open','resolved')),
  created_at  TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ
);
CREATE INDEX idx_ops_alerts_state ON ops_alerts (state, dedupe_key);

-- ───────────────────────── Immutability (PRO-SEC-008, PRO-INT-012) ─────────────────────────
-- PostgreSQL: block UPDATE/DELETE on append-only tables.
CREATE OR REPLACE FUNCTION proctoring_block_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'table % is append-only', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_immutable BEFORE UPDATE OR DELETE ON proctoring_audit_logs
  FOR EACH ROW EXECUTE FUNCTION proctoring_block_mutation();
CREATE TRIGGER trg_events_immutable BEFORE UPDATE OR DELETE ON proctoring_events
  FOR EACH ROW EXECUTE FUNCTION proctoring_block_mutation();
CREATE TRIGGER trg_access_immutable BEFORE UPDATE OR DELETE ON proctoring_evidence_access_logs
  FOR EACH ROW EXECUTE FUNCTION proctoring_block_mutation();

-- Answers and submissions: append-only; no new answer once the session is submitted (PRO-SES-013).
CREATE OR REPLACE FUNCTION proctoring_block_late_answer() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM proctoring_submissions WHERE session_id = NEW.session_id) THEN
    RAISE EXCEPTION 'session already submitted: answers are final' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_responses_no_late BEFORE INSERT ON proctoring_candidate_responses
  FOR EACH ROW EXECUTE FUNCTION proctoring_block_late_answer();
CREATE TRIGGER trg_responses_immutable BEFORE UPDATE OR DELETE ON proctoring_candidate_responses
  FOR EACH ROW EXECUTE FUNCTION proctoring_block_mutation();
CREATE TRIGGER trg_submissions_immutable BEFORE UPDATE OR DELETE ON proctoring_submissions
  FOR EACH ROW EXECUTE FUNCTION proctoring_block_mutation();

-- SQLite equivalents used only by the automated test harness
--@sqlite CREATE TRIGGER trg_audit_upd BEFORE UPDATE ON proctoring_audit_logs BEGIN SELECT RAISE(ABORT,'append-only'); END;
--@sqlite CREATE TRIGGER trg_audit_del BEFORE DELETE ON proctoring_audit_logs BEGIN SELECT RAISE(ABORT,'append-only'); END;
--@sqlite CREATE TRIGGER trg_events_upd BEFORE UPDATE ON proctoring_events BEGIN SELECT RAISE(ABORT,'append-only'); END;
--@sqlite CREATE TRIGGER trg_events_del BEFORE DELETE ON proctoring_events BEGIN SELECT RAISE(ABORT,'append-only'); END;
--@sqlite CREATE TRIGGER trg_access_upd BEFORE UPDATE ON proctoring_evidence_access_logs BEGIN SELECT RAISE(ABORT,'append-only'); END;
--@sqlite CREATE TRIGGER trg_access_del BEFORE DELETE ON proctoring_evidence_access_logs BEGIN SELECT RAISE(ABORT,'append-only'); END;
--@sqlite CREATE TRIGGER trg_resp_late BEFORE INSERT ON proctoring_candidate_responses WHEN EXISTS (SELECT 1 FROM proctoring_submissions WHERE session_id = NEW.session_id) BEGIN SELECT RAISE(ABORT,'session already submitted: answers are final'); END;
--@sqlite CREATE TRIGGER trg_resp_upd BEFORE UPDATE ON proctoring_candidate_responses BEGIN SELECT RAISE(ABORT,'append-only'); END;
--@sqlite CREATE TRIGGER trg_resp_del BEFORE DELETE ON proctoring_candidate_responses BEGIN SELECT RAISE(ABORT,'append-only'); END;
--@sqlite CREATE TRIGGER trg_sub_upd BEFORE UPDATE ON proctoring_submissions BEGIN SELECT RAISE(ABORT,'append-only'); END;
--@sqlite CREATE TRIGGER trg_sub_del BEFORE DELETE ON proctoring_submissions BEGIN SELECT RAISE(ABORT,'append-only'); END;
