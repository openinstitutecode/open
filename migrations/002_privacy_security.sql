-- 002: privacy impact assessments (PRO-SEC-016) and security incident register (PRO-SEC-019). Additive only.
CREATE TABLE privacy_impact_assessments (
  id             TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL,
  scope          TEXT NOT NULL,                 -- 'institution' or an exam id
  features       JSONB NOT NULL,                -- high-risk features this assessment covers, e.g. ["secondary_camera","audio","recording","ai"]
  risks          JSONB NOT NULL,                -- [{risk, likelihood, impact, mitigation}]
  summary        TEXT NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('draft','approved','withdrawn')),
  prepared_by    TEXT NOT NULL,
  approved_by    TEXT,
  approved_at    TIMESTAMPTZ,
  review_due_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_pia_inst ON privacy_impact_assessments (institution_id, scope, status);

CREATE TABLE security_incidents (
  id             TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('suspected_breach','unauthorised_access','evidence_tampering','credential_compromise','availability','other')),
  severity       TEXT NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  status         TEXT NOT NULL CHECK (status IN ('detected','contained','investigating','notified','resolved')),
  summary        TEXT NOT NULL,
  personal_data_involved INTEGER NOT NULL DEFAULT 0,
  detected_at    TIMESTAMPTZ NOT NULL,
  notify_by      TIMESTAMPTZ,                   -- regulator notification deadline when personal data is involved
  timeline       JSONB NOT NULL,                -- append-only list of {at, by, action, note}
  reported_by    TEXT NOT NULL,
  closed_at      TIMESTAMPTZ
);
CREATE INDEX idx_secinc_status ON security_incidents (institution_id, status);

-- PRO-ACC-013: fairness reviews of cases/alerts that may have been affected by circumstances rather than conduct
CREATE TABLE fairness_reviews (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL REFERENCES proctoring_sessions(id),
  incident_id TEXT REFERENCES proctoring_incidents(id),
  factors     JSONB NOT NULL,
  notes       TEXT NOT NULL,
  outcome     TEXT NOT NULL CHECK (outcome IN ('no_effect','may_have_affected','affected')),
  reviewer    TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_fairness_session ON fairness_reviews (session_id);
