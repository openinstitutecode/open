# Batch 7 plan (generated from the Batch 6 register)

Read this instead of exploring the repository. Conventions: one service per feature in `src/services/b7/` named `PRO-B7-<AREA>-<NNN>.<slug>.js` using `defineService` (copy any file in `src/services/b6` as the pattern); register keys are `b7Name`; add routes in `src/api/routes-b7.js` (copy `routes-b6.js`); add a migration `008_batch7.sql` + `.down.sql` (numbers must be contiguous; every migration needs a rollback); add tests `tests/batch7-*.test.js` whose titles end with `(PRO-B7-AREA-NNN)`; add the new areas to `src/lib/service-manifest.js`; run `npm test`.

Before writing code run `npm test` (must be 223/223) and read `BATCH6_HANDOVER.md` for what is already wired.

## Not built (⬜ 151)

### UI-ADM (42)
- UI-ADM-001 Proctoring service overview
- UI-ADM-002 Dependency health dashboard
- UI-ADM-003 Feature implementation register
- UI-ADM-004 Proctoring policy editor
- UI-ADM-005 Policy version comparison
- UI-ADM-006 Policy preview and validation
- UI-ADM-007 Policy activation and rollback
- UI-ADM-008 Proctoring template management
- UI-ADM-009 Device compatibility configuration
- UI-ADM-010 SEB configuration management
- UI-ADM-011 Trusted-origin management
- UI-ADM-012 Camera policy management
- UI-ADM-013 Secondary-camera policy management
- UI-ADM-014 Accommodation administration
- UI-ADM-015 Identity review queue
- UI-ADM-016 Identity appeal management
- UI-ADM-017 Incident governance settings
- UI-ADM-018 Evidence retention configuration
- UI-ADM-019 Privacy request management
- UI-ADM-020 Deletion verification dashboard
- UI-ADM-021 Key and certificate status
- UI-ADM-022 Integration configuration
- UI-ADM-023 Integration failure queue
- UI-ADM-024 Webhook delivery history
- UI-ADM-025 Notification provider configuration
- UI-ADM-026 Background job dashboard
- UI-ADM-027 Dead-letter queue console
- UI-ADM-028 AI model registry interface
- UI-ADM-029 AI threshold management
- UI-ADM-030 AI performance dashboard
- UI-ADM-031 Evidence storage dashboard
- UI-ADM-032 Backup and restore dashboard
- UI-ADM-033 Audit report generator
- UI-ADM-034 Security events dashboard
- UI-ADM-035 Operational alert console
- UI-ADM-036 Performance dashboard
- UI-ADM-037 Cost and resource dashboard
- UI-ADM-038 Release and feature-flag controls
- UI-ADM-039 Maintenance mode controls
- UI-ADM-040 Configuration drift dashboard
- UI-ADM-041 Disaster recovery dashboard
- UI-ADM-042 Administrative access history

### UI-CAN (34)
- UI-CAN-001 Candidate session dashboard
- UI-CAN-002 Session instructions
- UI-CAN-003 Policy disclosure
- UI-CAN-004 Accommodation confirmation
- UI-CAN-005 Identity verification
- UI-CAN-006 Identity failure recovery
- UI-CAN-007 Equipment compatibility checker
- UI-CAN-008 Camera troubleshooting
- UI-CAN-009 Microphone troubleshooting
- UI-CAN-010 Screen-sharing permissions
- UI-CAN-011 Network diagnostic page
- UI-CAN-012 Secondary-camera pairing
- UI-CAN-013 Secondary-camera preview
- UI-CAN-014 SEB verification page
- UI-CAN-015 Preflight checklist
- UI-CAN-016 Session waiting room
- UI-CAN-017 Session readiness confirmation
- UI-CAN-018 Active session status
- UI-CAN-019 Warning history
- UI-CAN-020 Pause or extension request
- UI-CAN-021 Technical support request
- UI-CAN-022 Emergency interruption workflow
- UI-CAN-023 Reconnection recovery page
- UI-CAN-024 Session resumption confirmation
- UI-CAN-025 Submission progress page
- UI-CAN-026 Submission receipt page
- UI-CAN-027 Session completion page
- UI-CAN-028 Candidate explanation form
- UI-CAN-029 Appeal submission page
- UI-CAN-030 Appeal status page
- UI-CAN-031 Privacy information page
- UI-CAN-032 Accessibility support page
- UI-CAN-033 Browser compatibility help
- UI-CAN-034 Evidence-processing status

### UI-INV (28)
- UI-INV-001 Invigilator dashboard
- UI-INV-002 Assigned session list
- UI-INV-003 Live session status board
- UI-INV-004 Candidate roster
- UI-INV-005 Waiting-room controls
- UI-INV-006 Live camera wall
- UI-INV-007 Secondary-camera monitor
- UI-INV-008 Screen-view panel
- UI-INV-009 Candidate session timeline
- UI-INV-010 Real-time alert queue
- UI-INV-011 Explainable risk panel
- UI-INV-012 Evidence viewer
- UI-INV-013 Evidence integrity indicator
- UI-INV-014 Technical interruption queue
- UI-INV-015 Candidate messaging
- UI-INV-016 Pause and resume controls
- UI-INV-017 Escalation and handover
- UI-INV-018 Reviewer notes
- UI-INV-019 Incident creation and triage
- UI-INV-020 Case assignment
- UI-INV-021 Evidence bookmarking
- UI-INV-022 Review checklist
- UI-INV-023 Candidate explanation viewer
- UI-INV-024 Incident finding form
- UI-INV-025 Connection-health dashboard
- UI-INV-026 Invigilator workload dashboard
- UI-INV-027 Supervisor oversight dashboard
- UI-INV-028 Intervention audit history

### UX (18)
- UX-001 Responsive layout verification
- UX-002 Accessible form labels
- UX-003 Keyboard navigation
- UX-004 Visible focus indicators
- UX-005 Accessible status announcements
- UX-006 Consistent loading states
- UX-007 Empty-state handling
- UX-008 Recoverable error states
- UX-009 Form validation
- UX-010 Duplicate-submit prevention
- UX-011 Destructive-action confirmation
- UX-012 Expired-authentication recovery
- UX-013 Permission-denied handling
- UX-014 Stale-data indication
- UX-015 Pagination and filtering
- UX-016 Safe form-state preservation
- UX-017 Consistent status labels
- UX-020 Frontend error telemetry

### UI-SUP (13)
- UI-SUP-001 Proctoring support queue
- UI-SUP-002 Session diagnostic lookup
- UI-SUP-003 Connectivity troubleshooting
- UI-SUP-004 Device-check troubleshooting
- UI-SUP-005 Upload failure diagnostics
- UI-SUP-006 Integration error inspection
- UI-SUP-007 Job failure inspection
- UI-SUP-008 Notification delivery inspection
- UI-SUP-009 Recovery request workflow
- UI-SUP-010 Engineering escalation
- UI-SUP-011 Resolution notes
- UI-SUP-012 Service outage notices
- UI-SUP-013 Support action audit

### UI-REV (12)
- UI-REV-001 Reviewer work queue
- UI-REV-002 Evidence completeness workspace
- UI-REV-003 Incident review workspace
- UI-REV-004 Conflict-of-interest declaration
- UI-REV-005 Independent appeal workspace
- UI-REV-006 Decision history viewer
- UI-REV-007 Case comparison interface
- UI-REV-008 Procedural fairness checklist
- UI-REV-009 Evidence access audit viewer
- UI-REV-010 Compliance report viewer
- UI-REV-011 Controlled report export
- UI-REV-012 Case closure workspace

### EVD (2)
- EVD-005 Multipart upload recovery
- EVD-007 Upload malware scanning

### SES (1)
- SES-023 Session expiry reconciliation

### INT (1)
- INT-001 OIDC integration adapter

## Partial or unverified (🟨 128) — finish these before starting new areas

### MED (18)
- MED-002 STUN/TURN configuration management — ICE servers are configurable; no validation or reachability probe of STUN/TURN.
- MED-004 ICE failure recovery — Reconnection logic exists; ICE-specific recovery needs real browsers.
- MED-008 Stream quality telemetry — 
- MED-009 Adaptive media quality — 
- MED-012 Timestamp synchronization — 
- MED-013 Multi-camera synchronization — 
- MED-014 Stream ownership validation — 
- MED-015 Device conflict detection — 
- MED-016 Camera permission recovery — 
- MED-018 Screen-share failure recovery — 
- MED-019 Network handover recovery — 
- MED-020 Low-bandwidth degradation — 
- MED-021 Live-view authorization — 
- MED-022 Secondary-camera pairing security — 
- MED-023 Secondary-camera pairing expiry — 
- MED-025 Media-provider outage handling — 
- MED-026 Stream access audit — media.view is written to the audit log.
- MED-028 Browser capability diagnostics — 

### INT (13)
- INT-002 Candidate identity synchronization — 
- INT-003 Examination schedule ingestion — 
- INT-004 Eligibility verification adapter — 
- INT-005 Policy retrieval adapter — 
- INT-006 Session launch handoff — 
- INT-007 Session outcome delivery — 
- INT-008 Submission receipt integration — 
- INT-009 Incident outcome integration — 
- INT-012 Media provider adapter — 
- INT-014 Webhook replay protection — Timestamp tolerance of five minutes; no nonce store for inbound webhooks.
- INT-017 Integration schema versioning — Internal event schemas evolve safely; external portal contracts are versioned only by the API version header.
- INT-021 Integration contract testing — portal-reference exercises the contract; no external partner contract tests.
- INT-022 Integration failure reporting — 

### DB (12)
- DB-001 Versioned database migrations — Migrations 001-006 are ordered, tracked in schema_migrations and each has a .down.sql; DB-002 adds preflight checks.
- DB-003 Migration recovery procedures — Down scripts exist and BATCH5_DEPLOYMENT_RUNBOOK.md documents recovery; a failed-migration recovery drill on PostgreSQL has not been run.
- DB-004 Connection-pool monitoring — db.poolStats() (pg + sqlite) feeds SVC-004 dependency health and DB-023 capacity samples; no leak detection or exhaustion alert yet.
- DB-005 Transaction boundary enforcement — Submission finalisation, evidence seal + event, case creation and model approvals are transactional; a full audit of every multi-write path 
- DB-006 Referential integrity validation — Foreign keys exist; DB-017/DB-019 detect orphans and contradictions after the fact. No validation sweep of every FK in PostgreSQL.
- DB-007 Duplicate-record prevention — Unique keys on submissions, idempotency keys, jobs, notifications dedupe and event partitions; other candidates (e.g. one open session per s
- DB-013 Data reconciliation service — Portal event reconciliation (INTG-012), session reconciliation (B5-SES-021) and event reconciliation (B5-EVT-015) cover separate pairs; ther
- DB-014 Backup verification — verifyBackup re-hashes every file; JOB-019 runs it on a schedule and checks freshness.
- DB-015 Restore verification — Restore of the evidence volume is verified in tests; a PostgreSQL restore into an isolated instance has not been exercised (no PostgreSQL in
- DB-018 Sensitive-field encryption — Evidence files use envelope encryption with managed keys; database columns are not field-encrypted.
- DB-020 Database failure recovery — Restart and idempotent re-submission are tested; automatic pool reconnection after a PostgreSQL outage is delegated to pg and was not drille
- DB-022 Database migration compatibility — Policy: additive migrations only; DB-002 warns about NOT NULL without DEFAULT. No overlapping-version deployment test.

### AUT (11)
- AUT-001 OIDC metadata validation — JWKS-based verification exists; OIDC discovery-document validation was not implemented and needs a real identity provider to verify.
- AUT-002 Signing-key rotation — JWKS keys are refreshed; rotation drill needs a real IdP.
- AUT-003 Token claim validation — Forged alg=none, wrong-audience and expired tokens are rejected in the pentest self-test.
- AUT-004 Token revocation strategy — Candidate session tokens are short-lived and device-bound; portal JWT revocation needs the identity provider.
- AUT-009 Object-level authorization — Sessions/incidents are loaded with institution scoping; every object path was not individually audited.
- AUT-010 Institution isolation — Institution scoping in loaders; no dedicated cross-institution test matrix.
- AUT-011 Examination-scope isolation — 
- AUT-014 Service-to-service authentication — Portal service calls are signed; internal calls are in-process.
- AUT-019 CSRF protection — Not applicable by design: authentication is by bearer header, never by cookie. Assessment only; no automated test asserts the absence of Set
- AUT-020 Secure cookie configuration — No cookies are issued (see AUT-019).
- AUT-022 Authorization regression tests — Batch 4 pentest self-test plus tests/batch5-governance.test.js (every new admin route refused without credentials and for a candidate token)

### AIM (11)
- AIM-002 Model version pinning — Pins are stored and resolvable, and set by deploy/rollback. Batch 4 detectors run on the candidate device, so no server-side inference call 
- AIM-003 Model provenance verification — Artifact SHA-256 and provenance are recorded and required at registration; the artifact bytes themselves are not re-hashed (the artifact is 
- AIM-006 Inference request validation — 
- AIM-010 Model-serving health checks — 
- AIM-013 Confidence calibration evaluation — 
- AIM-020 Sensitive inference data minimization — 
- AIM-021 Inference-provider fallback — 
- AIM-023 Real-time inference prioritization — 
- AIM-025 AI cost attribution — 
- AIM-026 Model fairness evaluation — 
- AIM-027 Model error monitoring — 

### SEC (11)
- SEC-001 Broken-access-control audit — 
- SEC-002 Injection protection — All SQL is parameterised; the pentest self-test includes an injection probe.
- SEC-004 CSRF assessment — Assessment: bearer-header authentication, no cookies, so CSRF does not apply; recorded in BATCH5_SECURITY_AUDIT.md.
- SEC-010 Sensitive response minimization — 
- SEC-011 Rate-limit bypass testing — 
- SEC-013 Race-condition testing — Concurrent idempotent requests and concurrent schedule ticks are tested; no systematic race test of authorisation state.
- SEC-014 Privilege-escalation testing — 
- SEC-015 Session fixation protection — 
- SEC-016 Upload vulnerability testing — 
- SEC-019 Key management controls — 
- SEC-022 Security incident workflow — 

### OBS (11)
- OBS-001 Structured application logging — 
- OBS-003 Distributed tracing — W3C trace context is propagated; there is no span exporter or collector.
- OBS-004 Service metrics collection — 
- OBS-006 Database pool monitoring — 
- OBS-011 Upload failure monitoring — 
- OBS-014 Notification failure monitoring — 
- OBS-016 Security event monitoring — 
- OBS-017 Service-level indicators — 
- OBS-018 Service-level objectives — 
- OBS-020 Alert escalation — 
- OBS-021 Operational runbooks — BATCH5_OPERATIONS_RUNBOOK.md (documentation only; not drilled).

### QA (8)
- QA-003 Unit-test expansion — 
- QA-005 Authorization regression tests — 
- QA-006 Session lifecycle tests — Legal and illegal transitions are tested; terminal-state behaviour across every flow is not exhaustively tested.
- QA-022 Concurrency tests — Concurrent enqueue/idempotency/tick races are tested; no stress concurrency suite.
- QA-025 Migration tests — 
- QA-029 Test result provenance — BATCH5_TEST_REPORT.md records commands, runtime and results; not machine-generated per run.
- QA-030 Regression comparison — Baseline 125/125 versus 165/165 recorded in BATCH5_TEST_REPORT.md; a Batch 4 test was adjusted (documented there).
- QA-031 Acceptance-criteria verification — The register records test evidence for each implemented code.

### EVD (7)
- EVD-015 Storage-provider abstraction — Storage is behind one internal module, but only a filesystem provider exists.
- EVD-019 Evidence redaction — 
- EVD-022 Orphaned-object reconciliation — storageReconciliation finds missing files and orphan objects; JOB-016 runs it on a schedule.
- EVD-024 Evidence backup restoration — Whole-volume restore verified; selective restore with metadata not implemented.
- EVD-025 Deletion propagation — Files are removed and proven deleted; derivatives/caches beyond the evidence volume are not tracked.
- EVD-027 Evidence lifecycle state machine — States uploading/sealed/deleted exist; review and processing states are not modelled.
- EVD-028 Evidence provenance history — 

### SES (6)
- SES-002 Idempotent session creation — Duplicate-session detection plus Idempotency-Key on the enter route.
- SES-007 Clock-skew handling — Server time is authoritative; explicit skew tolerance reporting is limited.
- SES-010 Network interruption recovery — 
- SES-017 Finalization recovery — Finalisation is one transaction so it cannot be half-done; B5-JOB-018 completes overdue sessions and B5-SES-021 reports contradictions. No c
- SES-020 Session termination cleanup — Closure releases session state; teardown of live media streams was not verified.
- SES-022 Session recovery authorization — 

### INC (6)
- INC-001 Incident deduplication — 
- INC-002 Event-to-incident correlation — 
- INC-007 Reviewer workload balancing — 
- INC-013 Appeal acknowledgment — 
- INC-020 Evidence preservation during appeal — Legal hold can be applied; automatic preservation on appeal is not wired.
- INC-026 Controlled case export — 

### PERF (4)
- PERF-001 Baseline performance benchmarks — 
- PERF-003 Queue backpressure testing — Backpressure behaviour is tested functionally, not under sustained load.
- PERF-004 API concurrency testing — 
- PERF-018 Soak testing — 

### DEP (4)
- DEP-008 Release version tracking — Release version is read from package.json and shown in the inventory and OpenAPI document.
- DEP-009 Rollback procedures — Down migrations and BATCH5_DEPLOYMENT_RUNBOOK.md; rollback not drilled.
- DEP-013 Encrypted backup scheduling — scripts/backup.js creates backups; scheduling must be done by the operator (cron/systemd); JOB-019 only verifies.
- DEP-016 Disaster recovery runbook — docs/DEPLOYMENT.md and BATCH5_DEPLOYMENT_RUNBOOK.md; not drilled.

### OPS (3)
- OPS-001 Operational runbook registry — BATCH5_OPERATIONS_RUNBOOK.md (documentation only).
- OPS-002 Incident response ownership — Ownership and escalation contacts are stored per service unit; they are UNASSIGNED until an administrator sets them.
- OPS-006 External dependency register — Optional providers and whether they are configured are listed; no limitations/ownership register per provider.

### NOT (2)
- NOT-015 Security alert routing — 
- NOT-018 Provider health monitoring — 

### API (1)
- API-008 Request body limits — Per-route bodyLimit (1 MiB JSON, 9 MiB chunks) enforced before parsing; oversize probe in the Batch 4 pentest self-test.

## Suggested order

1. Turn ⬛ into 🟩 where the missing piece can be supplied (PostgreSQL run, browser run, GPU host).
2. The remaining backend-only blanks above (anything not in a `UI-` or `UX-` area).
3. The UI pages (`UI-*`): they need the same rules as the services — each page wired to existing endpoints, no mock data — and a browser to test, so they will be ⬛ until run in one.

