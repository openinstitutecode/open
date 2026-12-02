-- Batch G6: removes the indexes added by 014_g6_indexes.sql.
DROP INDEX IF EXISTS idx_bookmarks_session_id;
DROP INDEX IF EXISTS idx_stepup_challenges_session_id;
DROP INDEX IF EXISTS idx_pause_requests_session_id;
DROP INDEX IF EXISTS idx_session_interruptions_session_id;
DROP INDEX IF EXISTS idx_warnings_session_id;
DROP INDEX IF EXISTS idx_invigilator_assignments_exam_id;
DROP INDEX IF EXISTS idx_invigilator_notes_session_id;
DROP INDEX IF EXISTS idx_fairness_reviews_incident_id;
DROP INDEX IF EXISTS idx_ai_jobs_session_id;
DROP INDEX IF EXISTS idx_recording_segments_evidence_id;
DROP INDEX IF EXISTS idx_pentest_findings_run_id;
DROP INDEX IF EXISTS idx_b5_case_reopenings_incident_id;
DROP INDEX IF EXISTS idx_b5_model_approvals_model_id;
DROP INDEX IF EXISTS idx_b5_model_pins_model_id;
DROP INDEX IF EXISTS idx_b6_dataset_grants_dataset_id;
DROP INDEX IF EXISTS idx_b6_risk_history_risk_id;
