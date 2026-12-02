-- Batch 5: service lifecycle, API governance, durable jobs, event bus, notifications, session lifecycle, incident governance, model operations.
-- Additive only: no Batch 4 table is altered except through triggers on proctoring_sessions (PRO-B5-SES-001/018).

-- ── PRO-B5-SVC ──
CREATE TABLE b5_service_inventory (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, version TEXT NOT NULL, responsibilities JSONB NOT NULL, dependencies JSONB NOT NULL,
  owner TEXT NOT NULL, escalation TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE b5_dependency_events (
  id TEXT PRIMARY KEY, dependency TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('timeout','failure','recovered','degraded','isolated')),
  detail JSONB NOT NULL, at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_b5_dep_events ON b5_dependency_events (dependency, at);

-- ── PRO-B5-API ──
CREATE TABLE b5_idempotency_keys (
  scope TEXT NOT NULL, key TEXT NOT NULL, request_hash TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('in_progress','done')),
  status INTEGER, response TEXT, created_at TIMESTAMPTZ NOT NULL, PRIMARY KEY (scope, key)
);
CREATE TABLE b5_api_contract_violations (id TEXT PRIMARY KEY, route TEXT NOT NULL, status INTEGER NOT NULL, problems JSONB NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b5_api_deprecation_usage (route TEXT NOT NULL, day TEXT NOT NULL, hits INTEGER NOT NULL, last_seen_at TIMESTAMPTZ NOT NULL, PRIMARY KEY (route, day));
CREATE TABLE b5_api_abuse_signals (id TEXT PRIMARY KEY, subject TEXT NOT NULL, kind TEXT NOT NULL, count INTEGER NOT NULL, detail JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL);
CREATE TABLE b5_upload_usage (evidence_id TEXT PRIMARY KEY, chunks INTEGER NOT NULL, bytes BIGINT NOT NULL, updated_at TIMESTAMPTZ NOT NULL);

-- ── PRO-B5-JOB ──
CREATE TABLE b5_jobs (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, payload JSONB NOT NULL, priority INTEGER NOT NULL DEFAULT 5,
  status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed','dead','cancelled','blocked')),
  attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL, run_after TIMESTAMPTZ NOT NULL,
  lease_owner TEXT, lease_until TIMESTAMPTZ, cancel_requested INTEGER NOT NULL DEFAULT 0, idempotency_key TEXT UNIQUE,
  depends_on JSONB NOT NULL, progress INTEGER NOT NULL DEFAULT 0, progress_note TEXT, result JSONB, last_error TEXT,
  created_by TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL, started_at TIMESTAMPTZ, finished_at TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_b5_jobs_claim ON b5_jobs (status, priority, run_after);
CREATE INDEX idx_b5_jobs_type ON b5_jobs (type, status);
CREATE TABLE b5_job_attempts (
  id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES b5_jobs(id) ON DELETE CASCADE, attempt INTEGER NOT NULL, worker TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL, ended_at TIMESTAMPTZ,
  outcome TEXT NOT NULL CHECK (outcome IN ('running','succeeded','failed','timeout','cancelled','abandoned')), error TEXT
);
CREATE INDEX idx_b5_job_attempts ON b5_job_attempts (job_id, attempt);
CREATE TABLE b5_job_effects (job_key TEXT NOT NULL, effect_key TEXT NOT NULL, at TIMESTAMPTZ NOT NULL, PRIMARY KEY (job_key, effect_key));
CREATE TABLE b5_job_schedules (
  name TEXT PRIMARY KEY, job_type TEXT NOT NULL, every_ms INTEGER NOT NULL, payload JSONB NOT NULL, enabled INTEGER NOT NULL,
  last_enqueued_at TIMESTAMPTZ, next_run_at TIMESTAMPTZ NOT NULL, updated_by TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE b5_job_replays (id TEXT PRIMARY KEY, job_id TEXT NOT NULL, requested_by TEXT NOT NULL, approved_by TEXT, reason TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);

-- ── PRO-B5-EVT ──
CREATE TABLE b5_events (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, schema_version INTEGER NOT NULL, partition_key TEXT NOT NULL, seq INTEGER NOT NULL,
  producer TEXT NOT NULL, correlation_id TEXT, source JSONB NOT NULL, payload JSONB NOT NULL, sensitivity TEXT NOT NULL CHECK (sensitivity IN ('public','internal','restricted')),
  occurred_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL, UNIQUE (partition_key, seq)
);
CREATE INDEX idx_b5_events_type ON b5_events (type, created_at);
CREATE TABLE b5_event_consumers (name TEXT PRIMARY KEY, event_types JSONB NOT NULL, max_sensitivity TEXT NOT NULL CHECK (max_sensitivity IN ('public','internal','restricted')), enabled INTEGER NOT NULL, updated_at TIMESTAMPTZ NOT NULL);
CREATE TABLE b5_event_deliveries (
  event_id TEXT NOT NULL REFERENCES b5_events(id) ON DELETE CASCADE, consumer TEXT NOT NULL, partition_key TEXT NOT NULL, seq INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','delivered','dead','skipped')), attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL, last_error TEXT, delivered_at TIMESTAMPTZ, started_at TIMESTAMPTZ, PRIMARY KEY (event_id, consumer)
);
CREATE INDEX idx_b5_deliveries_due ON b5_event_deliveries (status, next_attempt_at);
CREATE TABLE b5_event_inbox (consumer TEXT NOT NULL, event_id TEXT NOT NULL, processed_at TIMESTAMPTZ NOT NULL, PRIMARY KEY (consumer, event_id));
CREATE TABLE b5_event_replays (id TEXT PRIMARY KEY, event_id TEXT NOT NULL, consumer TEXT NOT NULL, requested_by TEXT NOT NULL, reason TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);

-- ── PRO-B5-NOT ──
CREATE TABLE b5_notification_templates (
  code TEXT NOT NULL, version INTEGER NOT NULL, locale TEXT NOT NULL, purpose TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
  channels JSONB NOT NULL, status TEXT NOT NULL CHECK (status IN ('active','retired')), created_by TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (code, version, locale)
);
CREATE TABLE b5_notifications (
  id TEXT PRIMARY KEY, dedupe_key TEXT NOT NULL UNIQUE, template_code TEXT NOT NULL, template_version INTEGER NOT NULL, locale TEXT NOT NULL,
  recipient_ref TEXT NOT NULL, recipient_kind TEXT NOT NULL CHECK (recipient_kind IN ('candidate','staff','ops')), purpose TEXT NOT NULL,
  channel TEXT NOT NULL, channels_tried JSONB NOT NULL, status TEXT NOT NULL CHECK (status IN ('queued','sending','sent','delivered','failed','suppressed','dead')),
  attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TIMESTAMPTZ NOT NULL, send_at TIMESTAMPTZ NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
  consent INTEGER NOT NULL DEFAULT 1, provider_ref TEXT, last_error TEXT, created_at TIMESTAMPTZ NOT NULL, updated_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_b5_notifications_due ON b5_notifications (status, next_attempt_at);
CREATE TABLE b5_notification_events (id TEXT PRIMARY KEY, notification_id TEXT NOT NULL REFERENCES b5_notifications(id) ON DELETE CASCADE, status TEXT NOT NULL, detail JSONB NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b5_notification_events ON b5_notification_events (notification_id, at);

-- ── PRO-B5-DB / SES ──
CREATE TABLE b5_capacity_samples (id TEXT PRIMARY KEY, at TIMESTAMPTZ NOT NULL, tables JSONB NOT NULL, evidence_bytes BIGINT NOT NULL, pool JSONB NOT NULL);
CREATE TABLE b5_check_runs (id TEXT PRIMARY KEY, kind TEXT NOT NULL, ok INTEGER NOT NULL, findings JSONB NOT NULL, run_by TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b5_session_transition_rules (from_state TEXT NOT NULL, to_state TEXT NOT NULL, PRIMARY KEY (from_state, to_state));
INSERT INTO b5_session_transition_rules (from_state, to_state) VALUES
  ('waiting','admitted'),('waiting','abandoned'),('waiting','terminated'),
  ('admitted','active'),('admitted','waiting'),('admitted','abandoned'),('admitted','terminated'),
  ('active','paused'),('active','locked'),('active','disconnected'),('active','submitted'),('active','terminated'),('active','abandoned'),
  ('paused','active'),('paused','locked'),('paused','disconnected'),('paused','submitted'),('paused','terminated'),('paused','abandoned'),
  ('locked','active'),('locked','paused'),('locked','disconnected'),('locked','submitted'),('locked','terminated'),('locked','abandoned'),
  ('disconnected','active'),('disconnected','paused'),('disconnected','locked'),('disconnected','abandoned'),('disconnected','submitted'),('disconnected','terminated'),
  ('submitted','closed'),('abandoned','closed'),('terminated','closed');
CREATE TABLE b5_session_transitions (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, from_state TEXT NOT NULL, to_state TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE INDEX idx_b5_session_transitions ON b5_session_transitions (session_id, at);

CREATE OR REPLACE FUNCTION b5_session_state_guard() RETURNS trigger AS $$
BEGIN
  IF NEW.state <> OLD.state THEN
    IF NOT EXISTS (SELECT 1 FROM b5_session_transition_rules WHERE from_state = OLD.state AND to_state = NEW.state) THEN
      RAISE EXCEPTION 'illegal session transition % -> %', OLD.state, NEW.state USING ERRCODE = '23514';
    END IF;
    INSERT INTO b5_session_transitions (id, session_id, from_state, to_state, at) VALUES (gen_random_uuid()::text, NEW.id, OLD.state, NEW.state, now());
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER b5_session_state_guard BEFORE UPDATE OF state ON proctoring_sessions FOR EACH ROW EXECUTE FUNCTION b5_session_state_guard();
--@sqlite CREATE TRIGGER b5_session_state_guard BEFORE UPDATE OF state ON proctoring_sessions WHEN NEW.state <> OLD.state
--@sqlite BEGIN
--@sqlite   SELECT RAISE(ABORT, 'illegal session transition') WHERE NOT EXISTS (SELECT 1 FROM b5_session_transition_rules WHERE from_state = OLD.state AND to_state = NEW.state);
--@sqlite   INSERT INTO b5_session_transitions (id, session_id, from_state, to_state, at) VALUES (lower(hex(randomblob(16))), NEW.id, OLD.state, NEW.state, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
--@sqlite END;

-- ── PRO-B5-INC ──
CREATE TABLE b5_decisions (
  id TEXT PRIMARY KEY, incident_id TEXT NOT NULL REFERENCES proctoring_incidents(id) ON DELETE CASCADE, version INTEGER NOT NULL,
  finding TEXT, consequence TEXT NOT NULL, rationale TEXT NOT NULL,
  decided_by TEXT NOT NULL, supersedes TEXT, change_reason TEXT, created_at TIMESTAMPTZ NOT NULL, UNIQUE (incident_id, version)
);
CREATE TABLE b5_coi_declarations (id TEXT PRIMARY KEY, incident_id TEXT NOT NULL REFERENCES proctoring_incidents(id) ON DELETE CASCADE, reviewer TEXT NOT NULL, has_conflict INTEGER NOT NULL, detail TEXT, at TIMESTAMPTZ NOT NULL, UNIQUE (incident_id, reviewer));
CREATE TABLE b5_case_checklist (incident_id TEXT NOT NULL REFERENCES proctoring_incidents(id) ON DELETE CASCADE, step TEXT NOT NULL, done_by TEXT NOT NULL, done_at TIMESTAMPTZ NOT NULL, note TEXT, PRIMARY KEY (incident_id, step));
CREATE TABLE b5_case_reopenings (id TEXT PRIMARY KEY, incident_id TEXT NOT NULL REFERENCES proctoring_incidents(id) ON DELETE CASCADE, reopened_by TEXT NOT NULL, authority_ref TEXT NOT NULL, reason TEXT NOT NULL, prior_status TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b5_review_escalations (incident_id TEXT NOT NULL, stage TEXT NOT NULL CHECK (stage IN ('approaching','missed')), due_at TIMESTAMPTZ NOT NULL, escalated_at TIMESTAMPTZ NOT NULL, PRIMARY KEY (incident_id, stage, due_at));

-- ── PRO-B5-AIM ──
CREATE TABLE b5_models (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, version TEXT NOT NULL, artifact_sha256 TEXT NOT NULL, provenance JSONB NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('registered','approved','deployed','retired')), created_by TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL, UNIQUE (name, version)
);
CREATE TABLE b5_model_approvals (id TEXT PRIMARY KEY, model_id TEXT NOT NULL REFERENCES b5_models(id), requested_by TEXT NOT NULL, approved_by TEXT, decision TEXT NOT NULL CHECK (decision IN ('requested','approved','rejected')), reason TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b5_model_pins (workflow TEXT PRIMARY KEY, model_id TEXT NOT NULL REFERENCES b5_models(id), pinned_by TEXT NOT NULL, pinned_at TIMESTAMPTZ NOT NULL);
CREATE TABLE b5_model_deployments (id TEXT PRIMARY KEY, workflow TEXT NOT NULL, model_id TEXT NOT NULL, previous_model_id TEXT, action TEXT NOT NULL CHECK (action IN ('deploy','rollback')), by TEXT NOT NULL, reason TEXT NOT NULL, at TIMESTAMPTZ NOT NULL);
CREATE TABLE b5_threshold_versions (
  id TEXT PRIMARY KEY, rule_ref TEXT NOT NULL, version INTEGER NOT NULL, value DOUBLE PRECISION NOT NULL, proposed_by TEXT NOT NULL, approved_by TEXT,
  status TEXT NOT NULL CHECK (status IN ('proposed','active','superseded','rejected')), reason TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL, UNIQUE (rule_ref, version)
);
CREATE TABLE b5_ai_kill_switches (capability TEXT PRIMARY KEY, disabled INTEGER NOT NULL, reason TEXT NOT NULL, changed_by TEXT NOT NULL, changed_at TIMESTAMPTZ NOT NULL);
