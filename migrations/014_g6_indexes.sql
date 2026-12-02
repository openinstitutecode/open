-- Batch G6: indexes for the 16 links between tables that the index adequacy check (/v1/admin/db/indexes) found unindexed.
-- Each is a lookup that the live desks and reports perform by session, exam, incident or model, and without them the database reads the whole table.

CREATE INDEX IF NOT EXISTS idx_bookmarks_session_id ON bookmarks (session_id);
CREATE INDEX IF NOT EXISTS idx_stepup_challenges_session_id ON stepup_challenges (session_id);
CREATE INDEX IF NOT EXISTS idx_pause_requests_session_id ON pause_requests (session_id);
CREATE INDEX IF NOT EXISTS idx_session_interruptions_session_id ON session_interruptions (session_id);
CREATE INDEX IF NOT EXISTS idx_warnings_session_id ON warnings (session_id);
CREATE INDEX IF NOT EXISTS idx_invigilator_assignments_exam_id ON invigilator_assignments (exam_id);
CREATE INDEX IF NOT EXISTS idx_invigilator_notes_session_id ON invigilator_notes (session_id);
CREATE INDEX IF NOT EXISTS idx_fairness_reviews_incident_id ON fairness_reviews (incident_id);
CREATE INDEX IF NOT EXISTS idx_ai_jobs_session_id ON ai_jobs (session_id);
CREATE INDEX IF NOT EXISTS idx_recording_segments_evidence_id ON recording_segments (evidence_id);
CREATE INDEX IF NOT EXISTS idx_pentest_findings_run_id ON pentest_findings (run_id);
CREATE INDEX IF NOT EXISTS idx_b5_case_reopenings_incident_id ON b5_case_reopenings (incident_id);
CREATE INDEX IF NOT EXISTS idx_b5_model_approvals_model_id ON b5_model_approvals (model_id);
CREATE INDEX IF NOT EXISTS idx_b5_model_pins_model_id ON b5_model_pins (model_id);
CREATE INDEX IF NOT EXISTS idx_b6_dataset_grants_dataset_id ON b6_dataset_grants (dataset_id);
CREATE INDEX IF NOT EXISTS idx_b6_risk_history_risk_id ON b6_risk_history (risk_id);
