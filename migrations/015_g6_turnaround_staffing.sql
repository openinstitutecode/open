-- Batch G6: how fast a case must be decided (review turnaround tiers) and how many invigilators an exam needs (staffing plan).
-- Neither existed: a case only had the deadlines the candidate sees, and invigilators were recorded per live session, not planned per exam.

CREATE TABLE g6_review_tiers (
  exam_id    TEXT PRIMARY KEY REFERENCES portal_exams(exam_id) ON DELETE CASCADE,
  tier       TEXT NOT NULL CHECK (tier IN ('urgent','priority','standard')),
  set_by     TEXT NOT NULL,
  reason     TEXT NOT NULL,
  set_at     TIMESTAMPTZ NOT NULL
);

CREATE TABLE g6_review_tier_history (
  id         TEXT PRIMARY KEY,
  exam_id    TEXT NOT NULL,
  tier       TEXT NOT NULL,
  set_by     TEXT NOT NULL,
  reason     TEXT NOT NULL,
  set_at     TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_g6_tier_history_exam ON g6_review_tier_history (exam_id, set_at);

CREATE TABLE g6_staffing_targets (
  exam_id                   TEXT PRIMARY KEY REFERENCES portal_exams(exam_id) ON DELETE CASCADE,
  candidates_per_invigilator INTEGER NOT NULL CHECK (candidates_per_invigilator BETWEEN 5 AND 100),
  set_by                    TEXT NOT NULL,
  set_at                    TIMESTAMPTZ NOT NULL
);

CREATE TABLE g6_exam_staff (
  id         TEXT PRIMARY KEY,
  exam_id    TEXT NOT NULL REFERENCES portal_exams(exam_id) ON DELETE CASCADE,
  person_ref TEXT NOT NULL,
  added_by   TEXT NOT NULL,
  added_at   TIMESTAMPTZ NOT NULL,
  removed_at TIMESTAMPTZ
);
CREATE INDEX idx_g6_exam_staff_exam ON g6_exam_staff (exam_id, removed_at);
