-- Rollback for 001_init.sql (PRO-QA-014). Destroys ALL proctoring data — take a backup first.
DROP TRIGGER IF EXISTS trg_audit_immutable ON proctoring_audit_logs;
DROP TRIGGER IF EXISTS trg_events_immutable ON proctoring_events;
DROP TRIGGER IF EXISTS trg_access_immutable ON proctoring_evidence_access_logs;
DROP TABLE IF EXISTS ops_alerts, rollout_flags, seb_config_registry, integration_outbox,
  proctoring_service_health, proctoring_audit_logs, privacy_requests, invigilator_notes,
  invigilator_assignments, warnings, session_interruptions, pause_requests, stepup_challenges,
  identity_checks, consents, proctoring_accommodations, proctoring_submissions,
  proctoring_candidate_responses, proctoring_incident_reviews, incident_links, proctoring_incidents,
  bookmarks, legal_holds, proctoring_evidence_access_logs, proctoring_evidence, proctoring_alerts,
  proctoring_events, proctoring_streams, proctoring_device_pairings, proctoring_devices,
  proctoring_sessions, proctoring_policy_versions, proctoring_policies, portal_exam_questions,
  portal_roster, portal_exams CASCADE;
DROP FUNCTION IF EXISTS proctoring_block_mutation() CASCADE;
