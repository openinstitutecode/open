# Batch 8 plan (generated from the Batch 7 register)

Read this instead of exploring the repository. Conventions are unchanged: one service per feature in `src/services/b8/` named `PRO-B8-<AREA>-<NNN>.<slug>.js` using `defineService` (copy any file in `src/services/b7`); add `B8-<AREA>` to the unit that owns it in `src/lib/service-manifest.js`; routes go in `src/api/routes-b8.js`; tables in `migrations/009_batch8.sql` (+ `.down.sql`); tests named `tests/batch8-*.test.js` with the feature code in each test title; extend `src/kernel/define.js` so the code pattern accepts `B8`; copy `scripts/gen-register-b7.js` to produce the Batch 8 register. Mark a feature BLACK (`status: 'blackbox'` plus a `limitations` text) when it is fully built but part of it could not be exercised here.

Before writing code run `npm test` (must be 343/343) and read `BATCH7_HANDOVER.md`. Remaining after Batch 7: 146 catalogue rows.

## Not built / ADM (42)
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

## Not built / CAN (34)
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

## Not built / INV (28)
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

## Not built / REV (12)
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

## Not built / UX (18)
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

## Partial / AIM (1)
- AIM-002 Model version pinning

## Partial / AUT (2)
- AUT-004 Token revocation strategy
- AUT-022 Authorization regression tests

## Partial / DB (3)
- DB-014 Backup verification
- DB-015 Restore verification
- DB-020 Database failure recovery

## Partial / EVD (2)
- EVD-019 Evidence redaction
- EVD-022 Orphaned-object reconciliation

## Partial / QA (1)
- QA-003 Unit-test expansion

## Partial / SEC (1)
- SEC-004 CSRF assessment

## Partial / SES (2)
- SES-002 Idempotent session creation
- SES-020 Session termination cleanup
