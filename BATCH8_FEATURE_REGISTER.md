# Batch 8 feature register

Legend: 🟩 built and verified by a passing test   🟦 back end built and tested through the API, page never opened in a browser   ⬛ fully built, but part of it could not be exercised in this environment (see the limitation)   🟨 partial or unverified   ⬜ not built

Built in Batch 7: **136** (🟩 1, ⬛ 5, 🟨 1). Whole catalogue: 🟩 403  ⬛ 46  🟨 6  ⬜ 5.

## Built in Batch 7

| | Code | Feature | Service | Tests | Limitation |
|---|---|---|---|---|---|
| ⬛ | PRO-B5-DB-014 | Backup verification | `b8BackupVerify` | batch8-ops.test.js | Verification of encrypted backups written by this system is tested with real backups, including a tampered file and a missing table. Verification of a PostgreSQL pg_dump backup is not done here. |
| ⬛ | PRO-B5-DB-015 | Restore verification | `b8RestoreVerify` | batch8-ops.test.js | The drill restores a real encrypted backup into a scratch SQLite database and counts every table. Restoring into PostgreSQL (types, sequences, constraints, extensions) is not exercised here and is the part still needing a staging run. |
| ⬛ | PRO-B5-SES-002 | Idempotent session creation | `b8SessionGuard` | batch8-ops.test.js | The race check is exercised against the real entry path with parallel calls on the single-connection SQLite adapter. PostgreSQL with many connections and real network timing was not exercised. |
| ⬛ | PRO-B5-SES-020 | Session termination cleanup | `b8TerminationCleanup` | batch8-ops.test.js | Cleanup is tested on real sessions with rooms, pairings, devices, interruptions and requests, and it is idempotent. Third-party video rooms (external provider) are only listed, not closed: that needs the provider. |
| ⬛ | PRO-B5-AUT-022 | Authorization regression tests | `b8AuthzRegression` | batch8-ops.test.js, batch8-routes.test.js | Compares the route table with the permissions table and probes the real access service. It does not send HTTP requests with real tokens through the server, and it cannot see authorization rules written inside individual handlers. |
| 🟩 | PRO-B5-EVD-022 | Orphaned-object reconciliation | `b8OrphanReconciler` | batch8-ops.test.js |  |
| 🟨 | PRO-B5-AIM-002 | Model version pinning | `b8ModelPinGate` | batch8-ops.test.js | The gate (pin match, digest match, approval present, every decision recorded) is tested. It is not yet called from the inference path itself: whoever runs a model must call assertAllowed first, and that wiring was not changed here. |
| 🟦 | PRO-B5-UI-CAN-001 | Candidate session dashboard | `b8CanDashboard` | batch8-candidate1.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-002 | Session instructions | `b8CanInstructions` | batch8-candidate1.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-003 | Policy disclosure | `b8CanDisclosure` | batch8-candidate1.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-004 | Accommodation confirmation | `b8CanAccommodation` | batch8-candidate1.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-005 | Identity verification | `b8CanIdentity` | batch8-candidate1.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-006 | Identity failure recovery | `b8CanIdentityHelp` | batch8-candidate1.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-007 | Equipment compatibility checker | `b8CanEquipment` | batch8-candidate1.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-008 | Camera troubleshooting | `b8CanCameraHelp` | batch8-candidate1.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-009 | Microphone troubleshooting | `b8CanMicHelp` | batch8-candidate1.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-010 | Screen-sharing permissions | `b8CanScreenHelp` | batch8-candidate1.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-011 | Network diagnostic page | `b8CanNetwork` | batch8-candidate1.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-015 | Preflight checklist | `b8CanPreflight` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-016 | Session waiting room | `b8CanWaiting` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-017 | Session readiness confirmation | `b8CanReadiness` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-018 | Active session status | `b8CanActive` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-019 | Warning history | `b8CanWarnings` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-020 | Pause or extension request | `b8CanRequests` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-021 | Technical support request | `b8CanSupport` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-023 | Reconnection recovery page | `b8CanReconnect` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-025 | Submission progress page | `b8CanSubmitProgress` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-026 | Submission receipt page | `b8CanReceipt` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-027 | Session completion page | `b8CanCompletion` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-028 | Candidate explanation form | `b8CanExplanation` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-029 | Appeal submission page | `b8CanAppeal` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-030 | Appeal status page | `b8CanAppealStatus` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-031 | Privacy information page | `b8CanPrivacyInfo` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-032 | Accessibility support page | `b8CanAccessibility` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-033 | Browser compatibility help | `b8CanBrowserHelp` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-CAN-034 | Evidence-processing status | `b8CanEvidenceStatus` | batch8-candidate2.test.js | The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used. |
| 🟦 | PRO-B5-UI-INV-001 | Invigilator dashboard | `b8InvDashboard` | batch8-desk1.test.js | The summary (counts, attention list, deadlines) is tested through the API; the dashboard page was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-INV-002 | Assigned session list | `b8InvSessions` | batch8-desk1.test.js | Scoping, validated filters, sorting and paging are tested through the API; the list page was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-INV-003 | Live session status board | `b8InvBoard` | batch8-desk1.test.js | Tile content, grouping and staleness stamping are tested through the API; the board page and its refresh loop were NOT run in a browser. |
| 🟦 | PRO-B5-UI-INV-004 | Candidate roster | `b8InvRoster` | batch8-desk1.test.js | Roster joining, absence detection and the assigned-exam rule are tested through the API; the roster page was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-INV-005 | Waiting-room controls | `b8InvWaiting` | batch8-desk1.test.js | Readiness listing and the admit / hold / refuse rules are tested through the API; the controls were NOT used in a browser. |
| 🟦 | PRO-B5-UI-INV-006 | Live camera wall | `b8InvWall` | batch8-desk1.test.js | The tile plan (who is shown, at what quality, within the viewer's bandwidth) is tested through the API; real video subscription and layout (public/invigilator-wall.js) were NOT run in a browser. |
| 🟦 | PRO-B5-UI-INV-007 | Secondary-camera monitor | `b8InvSecondary` | batch8-desk1.test.js | Device and stream status derivation is tested through the API with seeded rows; the monitor page and the live second-camera video were NOT run in a browser. |
| 🟦 | PRO-B5-UI-INV-008 | Screen-view panel | `b8InvScreen` | batch8-desk1.test.js | Share state, loss history and totals are tested through the API with seeded rows; the live screen video and the panel page were NOT run in a browser. |
| 🟦 | PRO-B5-UI-INV-009 | Candidate session timeline | `b8InvTimeline` | batch8-desk1.test.js | Merging, category filters and cursor paging are tested through the API; the timeline page was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-INV-010 | Real-time alert queue | `b8InvAlerts` | batch8-desk1.test.js | Queue ordering, incremental polling and disposal rules are tested through the API; live refresh and sound/visual cues in the page were NOT run in a browser. |
| 🟦 | PRO-B5-UI-INV-011 | Explainable risk panel | `b8InvRisk` | batch8-desk1.test.js | Explanations are built from stored alert data and tested through the API; the panel was NOT opened in a browser. Wording of explanations for real detector output depends on the detectors, which were not run here. |
| 🟦 | PRO-B5-UI-INV-012 | Evidence viewer | `b8InvEvidence` | batch8-desk1.test.js | Listing and the audited, purpose-bound open are tested through the API with seeded evidence; media playback in the page was NOT run in a browser. |
| 🟦 | PRO-B5-UI-INV-013 | Evidence integrity indicator | `b8InvIntegrity` | batch8-desk1.test.js | Verification outcomes (intact, broken chain, digest mismatch) are tested through the API with real sealed evidence and a deliberately altered event; the indicator in the page was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-INV-014 | Technical interruption queue | `b8InvInterruptions` | batch8-desk1.test.js | Combining and ageing of interruptions, device problems and technical pause requests is tested through the API; the queue page was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-INV-015 | Candidate messaging | `b8InvMessaging` | batch8-desk2.test.js | Template listing, the per-candidate rate limit and the addition checks are tested through the API; the message form was NOT used in a browser. |
| 🟦 | PRO-B5-UI-INV-016 | Pause and resume controls | `b8InvPause` | batch8-desk2.test.js | State reporting, decision rules and resume guards are tested through the API; the controls were NOT used in a browser. |
| 🟦 | PRO-B5-UI-INV-017 | Escalation and handover | `b8InvEscalation` | batch8-desk2.test.js | The escalation inbox (raise, take, resolve) and the handover wrapper are tested through the API; the pages were NOT used in a browser. Paging a person (SMS, pager) is the notification service and was not exercised. |
| 🟦 | PRO-B5-UI-INV-018 | Reviewer notes | `b8InvNotes` | batch8-desk2.test.js | Note rules and visibility are tested through the API; the notes panel was NOT used in a browser. The personal-details check is a word list, not understanding of text. |
| 🟦 | PRO-B5-UI-INV-019 | Incident creation and triage | `b8InvTriage` | batch8-desk2.test.js | Triage scoring, linked-item checks and creation through the case service are tested through the API; the form was NOT used in a browser. |
| 🟦 | PRO-B5-UI-INV-020 | Case assignment | `b8InvAssign` | batch8-desk2.test.js | Eligibility screening, workload ordering and assignment are tested through the API; the page was NOT used in a browser. |
| 🟦 | PRO-B5-UI-INV-021 | Evidence bookmarking | `b8InvBookmarks` | batch8-desk2.test.js | Validation, near-duplicate detection and listing are tested through the API; bookmarking from a playing recording was NOT done in a browser. |
| 🟦 | PRO-B5-UI-INV-022 | Review checklist | `b8InvChecklist` | batch8-desk2.test.js | Item rules (some derived from the record, some ticked by hand) are tested through the API; the checklist page was NOT used in a browser. |
| 🟦 | PRO-B5-UI-INV-023 | Candidate explanation viewer | `b8InvExplanations` | batch8-desk2.test.js | Timing flags and access rules are tested through the API; the viewer page was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-INV-024 | Incident finding form | `b8InvFinding` | batch8-desk2.test.js | Pre-checks and recording through the findings service are tested through the API; the form was NOT used in a browser. |
| 🟦 | PRO-B5-UI-INV-025 | Connection-health dashboard | `b8InvConnection` | batch8-desk2.test.js | Grading from stored samples is tested through the API with seeded measurements; real network behaviour was not observed and the page was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-INV-026 | Invigilator workload dashboard | `b8InvWorkload` | batch8-desk2.test.js | Load, response time and rebalancing advice are tested through the API with seeded assignments; the page was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-INV-027 | Supervisor oversight dashboard | `b8InvOversight` | batch8-desk2.test.js | Coverage, unattended-alert and open-escalation detection are tested through the API; the page was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-INV-028 | Intervention audit history | `b8InvInterventions` | batch8-desk2.test.js | Merging of warnings, pause decisions, escalations and audit actions is tested through the API; the history page was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-001 | Proctoring service overview | `b8AdmOverview` | batch8-admin1.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-002 | Dependency health dashboard | `b8AdmDeps` | batch8-admin1.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-003 | Feature implementation register | `b8AdmRegister` | batch8-admin1.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-004 | Proctoring policy editor | `b8AdmPolicyEditor` | batch8-admin1.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-005 | Policy version comparison | `b8AdmPolicyDiff` | batch8-admin1.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-006 | Policy preview and validation | `b8AdmPolicyPreview` | batch8-admin1.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-007 | Policy activation and rollback | `b8AdmPolicyActivation` | batch8-admin1.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-008 | Proctoring template management | `b8AdmTemplates` | batch8-admin1.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-009 | Device compatibility configuration | `b8AdmDeviceRules` | batch8-admin1.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-010 | SEB configuration management | `b8AdmSeb` | batch8-admin1.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-011 | Trusted-origin management | `b8AdmOrigins` | batch8-admin1.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-012 | Camera policy management | `b8AdmCameraPolicy` | batch8-admin1.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-013 | Secondary-camera policy management | `b8AdmSecondaryPolicy` | batch8-admin1.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-014 | Accommodation administration | `b8AdmAccommodations` | batch8-admin1.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-015 | Identity review queue | `b8AdmIdentityQueue` | batch8-admin2.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-016 | Identity appeal management | `b8AdmIdentityAppeals` | batch8-admin2.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-017 | Incident governance settings | `b8AdmIncidentGov` | batch8-admin2.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-018 | Evidence retention configuration | `b8AdmRetention` | batch8-admin2.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-019 | Privacy request management | `b8AdmPrivacy` | batch8-admin2.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-020 | Deletion verification dashboard | `b8AdmDeletion` | batch8-admin2.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-021 | Key and certificate status | `b8AdmKeyCerts` | batch8-admin2.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-022 | Integration configuration | `b8AdmIntegrationConfig` | batch8-admin2.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-023 | Integration failure queue | `b8AdmIntegFailures` | batch8-admin2.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-024 | Webhook delivery history | `b8AdmWebhooks` | batch8-admin2.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-025 | Notification provider configuration | `b8AdmNotifProviders` | batch8-admin2.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-026 | Background job dashboard | `b8AdmJobs` | batch8-admin2.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-027 | Dead-letter queue console | `b8AdmDeadLetters` | batch8-admin2.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-028 | AI model registry interface | `b8AdmModels` | batch8-admin3.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-029 | AI threshold management | `b8AdmThresholds` | batch8-admin3.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-030 | AI performance dashboard | `b8AdmAiPerformance` | batch8-admin3.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-031 | Evidence storage dashboard | `b8AdmStorage` | batch8-admin3.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-032 | Backup and restore dashboard | `b8AdmBackups` | batch8-admin3.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-033 | Audit report generator | `b8AdmAuditReport` | batch8-admin3.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-034 | Security events dashboard | `b8AdmSecurityEvents` | batch8-admin3.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-035 | Operational alert console | `b8AdmOpsAlerts` | batch8-admin3.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-036 | Performance dashboard | `b8AdmPerformance` | batch8-admin3.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-037 | Cost and resource dashboard | `b8AdmCosts` | batch8-admin3.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-038 | Release and feature-flag controls | `b8AdmReleases` | batch8-admin3.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-039 | Maintenance mode controls | `b8AdmMaintenance` | batch8-admin3.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-040 | Configuration drift dashboard | `b8AdmDrift` | batch8-admin3.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-041 | Disaster recovery dashboard | `b8AdmRecovery` | batch8-admin3.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-ADM-042 | Administrative access history | `b8AdmAccessHistory` | batch8-admin3.test.js | The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-REV-001 | Reviewer work queue | `b8RevQueue` | batch8-reviewer.test.js, batch8-routes.test.js | The queue (independence exclusions, due dates, ordering, filters) is tested through the API; the reviewer page (public/app/review.html) was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-REV-002 | Evidence completeness workspace | `b8RevCompleteness` | batch8-reviewer.test.js | Checks are tested through the API with seeded cases; the workspace page was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-REV-003 | Incident review workspace | `b8RevWorkspace` | batch8-reviewer.test.js | The case bundle, pseudonymisation and view logging are tested through the API; the workspace page was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-REV-004 | Conflict-of-interest declaration | `b8RevConflicts` | batch8-reviewer.test.js | Detection and the refusal of a false "no conflict" declaration are tested through the API; the declaration page was NOT opened in a browser. Relationships the system cannot see (family, friendship) still depend on the reviewer. |
| 🟦 | PRO-B5-UI-REV-005 | Independent appeal workspace | `b8RevAppeal` | batch8-reviewer.test.js | Independence rules, blinding and the case bundle are tested through the API; the appeal page was NOT opened in a browser. The appeal decision itself is recorded by the existing appeals service. |
| 🟦 | PRO-B5-UI-REV-006 | Decision history viewer | `b8RevDecisions` | batch8-reviewer.test.js | Version chain, diffs and reversal marking are tested through the API; the viewer page was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-REV-007 | Case comparison interface | `b8RevCompare` | batch8-reviewer.test.js | Similarity, difference listing and the inconsistency flag are tested through the API with seeded cases; the comparison page was NOT opened in a browser. Similarity is a transparent overlap of rules and event types, not a judgement of merit. |
| 🟦 | PRO-B5-UI-REV-008 | Procedural fairness checklist | `b8RevFairness` | batch8-reviewer.test.js | Computed checks and the sign-off rules are tested through the API; the checklist page was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-REV-009 | Evidence access audit viewer | `b8RevAccessAudit` | batch8-reviewer.test.js | Access listing, flags and summaries are tested through the API with seeded access logs; the viewer page was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-REV-010 | Compliance report viewer | `b8RevCompliance` | batch8-reviewer.test.js | Metrics and their definitions are tested through the API with seeded cases; the report page was NOT opened in a browser. Legal sufficiency for the Kenya Data Protection Act needs counsel. |
| 🟦 | PRO-B5-UI-REV-011 | Controlled report export | `b8RevExport` | batch8-reviewer.test.js | Purpose, rate limit, expiry, download cap, pseudonymisation and the digest are tested through the API; the export page was NOT opened in a browser. |
| 🟦 | PRO-B5-UI-REV-012 | Case closure workspace | `b8RevClosure` | batch8-reviewer.test.js | Readiness rules and closing are tested through the API; the closure page was NOT opened in a browser. Portal notification of the outcome is the existing outcome-release service (not called from here). |
| 🟦 | PRO-B5-UX-001 | Responsive layout verification | `b8UxResponsive` | batch8-routes.test.js, batch8-ux.test.js | A static audit of page markup and stylesheets (viewport declaration, fluid widths, media queries, overflow guards). No page was rendered at real viewport sizes, so visual overflow and wrapping are untested. |
| 🟦 | PRO-B5-UX-002 | Accessible form labels | `b8UxLabels` | batch8-ux.test.js | A static audit of HTML and of the h("input", ...) calls in page scripts. Real screen-reader output (NVDA, JAWS, VoiceOver) was not heard. |
| 🟦 | PRO-B5-UX-003 | Keyboard navigation | `b8UxKeyboard` | batch8-ux.test.js | A static audit (click handlers on non-interactive elements, positive tabindex, links without href, skip link, dialog Escape handling). Tab order and focus movement were not exercised in a browser. |
| 🟦 | PRO-B5-UX-004 | Visible focus indicators | `b8UxFocus` | batch8-ux.test.js | A static audit of stylesheets (outline removal, :focus-visible rules, focus-ring contrast computed from the declared colours). No browser rendered a focus ring, and colours set by script are not seen. |
| 🟦 | PRO-B5-UX-005 | Accessible status announcements | `b8UxAnnouncements` | batch8-ux.test.js | Message wording and the static audit (live regions present, announce() used after asynchronous work) are tested. No screen reader was run, so how each message is spoken is untested. |
| 🟦 | PRO-B5-UX-006 | Consistent loading states | `b8UxLoading` | batch8-ux.test.js | The timing policy and the static audit (pages call the API through the shared loading wrapper) are tested. How the spinner looks and feels was not seen in a browser. |
| 🟦 | PRO-B5-UX-007 | Empty-state handling | `b8UxEmpty` | batch8-ux.test.js | The classification (never had data / filtered out / not permitted / failed to load) and its wording are tested through the API; how an empty panel looks was not seen in a browser. |
| 🟦 | PRO-B5-UX-008 | Recoverable error states | `b8UxErrors` | batch8-ux.test.js | The mapping from API errors to a recovery action, and the back-off schedule, are tested through the API; the error panel was not seen in a browser. |
| 🟦 | PRO-B5-UX-009 | Form validation | `b8UxValidation` | batch8-routes.test.js, batch8-ux.test.js | Rules and messages are tested through the API and are served to the page so both validate identically; the page code that shows messages beside fields was not run in a browser. |
| 🟦 | PRO-B5-UX-010 | Duplicate-submit prevention | `b8UxDuplicateSubmit` | batch8-ux.test.js | The claim-once protocol is tested through the API including parallel claims; the page code that disables the button and sends the token was not run in a browser. |
| 🟦 | PRO-B5-UX-011 | Destructive-action confirmation | `b8UxConfirm` | batch8-ux.test.js | The request / typed-phrase / one-time consume protocol is tested through the API; the confirmation dialog was not seen in a browser. Wiring every destructive route to demand a confirmation id is a per-route decision not made here. |
| 🟦 | PRO-B5-UX-012 | Expired-authentication recovery | `b8UxAuthRecovery` | batch8-ux.test.js | Expiry stages and the return-path rules are tested through the API; the sign-in redirect and draft restore were not run in a browser, and there is no live identity provider here to sign the person back in. |
| 🟦 | PRO-B5-UX-013 | Permission-denied handling | `b8UxDenied` | batch8-ux.test.js | Guidance generation is tested through the API; the access-denied panel was not seen in a browser. |
| 🟦 | PRO-B5-UX-014 | Stale-data indication | `b8UxStale` | batch8-ux.test.js | Freshness classification and the stamped envelope are tested through the API; the "last updated" banner was not seen in a browser. |
| 🟦 | PRO-B5-UX-015 | Pagination and filtering | `b8UxFilters` | batch8-ux.test.js | Query normalisation, strict paging and saved filters are tested through the API; the filter bar was not seen in a browser. |
| 🟦 | PRO-B5-UX-016 | Safe form-state preservation | `b8UxFormState` | batch8-ux.test.js | Draft storage rules (versioning, size, forbidden fields, expiry) are tested through the API; restoring a draft into a page after reload was not run in a browser. Exam answers are NOT stored here: they use the answer autosave. |
| 🟦 | PRO-B5-UX-017 | Consistent status labels | `b8UxStatusLabels` | batch8-ux.test.js | The label catalogue and its completeness check against the database enumerations are tested; how labels render (colour, symbol) in each page was not seen in a browser. |
| 🟦 | PRO-B5-UX-020 | Frontend error telemetry | `b8UxTelemetry` | batch8-ux.test.js | Scrubbing, grouping and counting are tested through the API with synthetic reports; the browser reporter (public/app/ui8.js) was not run, so real error shapes from real browsers are untested. |

## Not built in Batch 7

| | Code | Feature | Status |
|---|---|---|---|
| 🟩 | PRO-B5-SVC-001 | Service inventory registry | undefined |
| 🟩 | PRO-B5-SVC-002 | Service readiness endpoint | undefined |
| 🟩 | PRO-B5-SVC-003 | Service liveness endpoint | undefined |
| 🟩 | PRO-B5-SVC-004 | Dependency health aggregation | undefined |
| 🟩 | PRO-B5-SVC-005 | Startup configuration validation | undefined |
| 🟩 | PRO-B5-SVC-006 | Graceful service shutdown | undefined |
| 🟩 | PRO-B5-SVC-007 | Dependency timeout enforcement | undefined |
| 🟩 | PRO-B5-SVC-008 | Service version compatibility | undefined |
| 🟩 | PRO-B5-SVC-009 | Optional dependency degradation | undefined |
| 🟩 | PRO-B5-SVC-010 | Service resource limits | undefined |
| 🟩 | PRO-B5-SVC-011 | Service configuration validation | undefined |
| 🟩 | PRO-B5-SVC-012 | Service dependency graph | undefined |
| 🟩 | PRO-B5-SVC-013 | Service startup ordering | undefined |
| 🟩 | PRO-B5-SVC-014 | Service shutdown cleanup | undefined |
| 🟩 | PRO-B5-SVC-015 | Service capability declarations | undefined |
| 🟩 | PRO-B5-SVC-016 | Service ownership metadata | undefined |
| 🟩 | PRO-B5-SVC-017 | Service failure isolation | undefined |
| 🟩 | PRO-B5-SVC-018 | Service inventory consistency | undefined |
| 🟩 | PRO-B5-API-001 | Central route inventory | undefined |
| 🟩 | PRO-B5-API-002 | Request schema validation | undefined |
| 🟩 | PRO-B5-API-003 | Response contract validation | undefined |
| 🟩 | PRO-B5-API-004 | Standard error envelopes | undefined |
| 🟩 | PRO-B5-API-005 | Request correlation identifiers | undefined |
| 🟩 | PRO-B5-API-006 | Distributed trace propagation | undefined |
| 🟩 | PRO-B5-API-007 | API version compatibility | undefined |
| 🟩 | PRO-B5-API-008 | Request body limits | undefined |
| 🟩 | PRO-B5-API-009 | Upload request limits | undefined |
| 🟩 | PRO-B5-API-010 | Route-level rate limiting | undefined |
| 🟩 | PRO-B5-API-011 | Identity-aware rate limiting | undefined |
| 🟩 | PRO-B5-API-012 | Request timeout enforcement | undefined |
| 🟩 | PRO-B5-API-013 | Idempotency key handling | undefined |
| 🟩 | PRO-B5-API-014 | Pagination enforcement | undefined |
| 🟩 | PRO-B5-API-015 | Secure CORS configuration | undefined |
| 🟩 | PRO-B5-API-016 | Security response headers | undefined |
| 🟩 | PRO-B5-API-017 | API permission registry | undefined |
| 🟩 | PRO-B5-API-018 | API contract documentation | undefined |
| 🟩 | PRO-B5-API-019 | API deprecation telemetry | undefined |
| 🟩 | PRO-B5-API-020 | API abuse detection | undefined |
| 🟩 | PRO-B5-API-021 | Downstream timeout budgets | undefined |
| 🟩 | PRO-B5-API-022 | Request size and complexity controls | undefined |
| 🟩 | PRO-B5-DB-001 | Versioned database migrations | undefined |
| 🟩 | PRO-B5-DB-002 | Migration preflight checks | undefined |
| ⬛ | PRO-B5-DB-003 | Migration recovery procedures | undefined |
| ⬛ | PRO-B5-DB-004 | Connection-pool monitoring | undefined |
| 🟩 | PRO-B5-DB-005 | Transaction boundary enforcement | undefined |
| ⬛ | PRO-B5-DB-006 | Referential integrity validation | undefined |
| 🟩 | PRO-B5-DB-007 | Duplicate-record prevention | undefined |
| 🟩 | PRO-B5-DB-008 | Optimistic concurrency controls | undefined |
| ⬛ | PRO-B5-DB-009 | Query timeout enforcement | undefined |
| 🟩 | PRO-B5-DB-010 | Slow-query diagnostics | undefined |
| 🟩 | PRO-B5-DB-011 | Index adequacy analysis | undefined |
| 🟩 | PRO-B5-DB-012 | Schema drift detection | undefined |
| 🟩 | PRO-B5-DB-013 | Data reconciliation service | undefined |
| 🟩 | PRO-B5-DB-016 | Retention enforcement | undefined |
| 🟩 | PRO-B5-DB-017 | Orphaned-record detection | undefined |
| 🟩 | PRO-B5-DB-018 | Sensitive-field encryption | undefined |
| 🟩 | PRO-B5-DB-019 | Data consistency monitoring | undefined |
| 🟨 | PRO-B5-DB-020 | Database failure recovery | undefined |
| 🟩 | PRO-B5-DB-021 | Read/write access separation | undefined |
| 🟩 | PRO-B5-DB-022 | Database migration compatibility | undefined |
| 🟩 | PRO-B5-DB-023 | Database capacity monitoring | undefined |
| 🟩 | PRO-B5-DB-024 | Data deletion verification | undefined |
| 🟩 | PRO-B5-JOB-001 | Durable job queue | undefined |
| 🟩 | PRO-B5-JOB-002 | Scheduled job registry | undefined |
| 🟩 | PRO-B5-JOB-003 | Job idempotency | undefined |
| 🟩 | PRO-B5-JOB-004 | Bounded exponential retries | undefined |
| 🟩 | PRO-B5-JOB-005 | Dead-letter queue | undefined |
| 🟩 | PRO-B5-JOB-006 | Job lease management | undefined |
| 🟩 | PRO-B5-JOB-007 | Job cancellation | undefined |
| 🟩 | PRO-B5-JOB-008 | Job timeout enforcement | undefined |
| 🟩 | PRO-B5-JOB-009 | Job concurrency limits | undefined |
| 🟩 | PRO-B5-JOB-010 | Job priority management | undefined |
| 🟩 | PRO-B5-JOB-011 | Job progress reporting | undefined |
| 🟩 | PRO-B5-JOB-012 | Job replay authorization | undefined |
| 🟩 | PRO-B5-JOB-013 | Stuck-job detection | undefined |
| 🟩 | PRO-B5-JOB-014 | Job execution audit | undefined |
| 🟩 | PRO-B5-JOB-015 | Scheduled retention jobs | undefined |
| 🟩 | PRO-B5-JOB-016 | Evidence reconciliation jobs | undefined |
| 🟩 | PRO-B5-JOB-017 | Notification retry jobs | undefined |
| 🟩 | PRO-B5-JOB-018 | Expired-session cleanup | undefined |
| 🟩 | PRO-B5-JOB-019 | Backup verification jobs | undefined |
| 🟩 | PRO-B5-JOB-020 | Worker shutdown recovery | undefined |
| 🟩 | PRO-B5-JOB-021 | Queue capacity controls | undefined |
| 🟩 | PRO-B5-JOB-022 | Job dependency management | undefined |
| 🟩 | PRO-B5-EVT-001 | Versioned event envelope | undefined |
| 🟩 | PRO-B5-EVT-002 | Transactional outbox | undefined |
| 🟩 | PRO-B5-EVT-003 | Consumer inbox deduplication | undefined |
| 🟩 | PRO-B5-EVT-004 | Durable event delivery | undefined |
| 🟩 | PRO-B5-EVT-005 | Event schema validation | undefined |
| 🟩 | PRO-B5-EVT-006 | Event producer authentication | undefined |
| 🟩 | PRO-B5-EVT-007 | Consumer acknowledgment | undefined |
| 🟩 | PRO-B5-EVT-008 | Event retry policies | undefined |
| 🟩 | PRO-B5-EVT-009 | Poison-event isolation | undefined |
| 🟩 | PRO-B5-EVT-010 | Event replay controls | undefined |
| 🟩 | PRO-B5-EVT-011 | Event ordering controls | undefined |
| 🟩 | PRO-B5-EVT-012 | Consumer lag monitoring | undefined |
| 🟩 | PRO-B5-EVT-013 | Event retention policies | undefined |
| 🟩 | PRO-B5-EVT-014 | Event provenance | undefined |
| 🟩 | PRO-B5-EVT-015 | Event reconciliation | undefined |
| 🟩 | PRO-B5-EVT-016 | Event schema evolution | undefined |
| 🟩 | PRO-B5-EVT-017 | Event processing metrics | undefined |
| 🟩 | PRO-B5-EVT-018 | Event authorization boundaries | undefined |
| 🟩 | PRO-B5-SES-001 | Formal session state machine | undefined |
| 🟩 | PRO-B5-SES-003 | Eligibility revalidation | undefined |
| 🟩 | PRO-B5-SES-004 | Concurrent session conflict control | undefined |
| 🟩 | PRO-B5-SES-005 | Session heartbeat leases | undefined |
| 🟩 | PRO-B5-SES-006 | Server-authoritative timing | undefined |
| 🟩 | PRO-B5-SES-007 | Clock-skew handling | undefined |
| 🟩 | PRO-B5-SES-008 | Authorized pause workflow | undefined |
| 🟩 | PRO-B5-SES-009 | Authorized extension workflow | undefined |
| 🟩 | PRO-B5-SES-010 | Network interruption recovery | undefined |
| 🟩 | PRO-B5-SES-011 | Safe session resumption | undefined |
| 🟩 | PRO-B5-SES-012 | Session abandonment handling | undefined |
| 🟩 | PRO-B5-SES-013 | Submission idempotency | undefined |
| 🟩 | PRO-B5-SES-014 | Atomic submission finalization | undefined |
| 🟩 | PRO-B5-SES-015 | Submission receipt generation | undefined |
| 🟩 | PRO-B5-SES-016 | Submission integrity verification | undefined |
| 🟩 | PRO-B5-SES-017 | Finalization recovery | undefined |
| 🟩 | PRO-B5-SES-018 | Session audit history | undefined |
| 🟩 | PRO-B5-SES-019 | Policy snapshot preservation | undefined |
| 🟩 | PRO-B5-SES-021 | Session-state reconciliation | undefined |
| 🟩 | PRO-B5-SES-022 | Session recovery authorization | undefined |
| 🟩 | PRO-B5-SES-023 | Session expiry reconciliation | undefined |
| 🟩 | PRO-B5-SES-024 | Administrative intervention history | undefined |
| 🟩 | PRO-B5-AUT-001 | OIDC metadata validation | undefined |
| ⬛ | PRO-B5-AUT-002 | Signing-key rotation | undefined |
| 🟩 | PRO-B5-AUT-003 | Token claim validation | undefined |
| 🟨 | PRO-B5-AUT-004 | Token revocation strategy | undefined |
| 🟩 | PRO-B5-AUT-005 | MFA enrollment controls | undefined |
| 🟩 | PRO-B5-AUT-006 | Privileged MFA enforcement | undefined |
| 🟩 | PRO-B5-AUT-007 | Login throttling | undefined |
| 🟩 | PRO-B5-AUT-008 | Account enumeration protection | undefined |
| 🟩 | PRO-B5-AUT-009 | Object-level authorization | undefined |
| 🟩 | PRO-B5-AUT-010 | Institution isolation | undefined |
| 🟩 | PRO-B5-AUT-011 | Examination-scope isolation | undefined |
| 🟩 | PRO-B5-AUT-012 | Invigilator assignment enforcement | undefined |
| 🟩 | PRO-B5-AUT-013 | Reviewer separation of duties | undefined |
| 🟩 | PRO-B5-AUT-014 | Service-to-service authentication | undefined |
| 🟩 | PRO-B5-AUT-015 | Short-lived service credentials | undefined |
| 🟩 | PRO-B5-AUT-016 | Secret rotation support | undefined |
| 🟩 | PRO-B5-AUT-017 | Privileged action audit | undefined |
| 🟩 | PRO-B5-AUT-018 | Safe logout and invalidation | undefined |
| 🟩 | PRO-B5-AUT-019 | CSRF protection | undefined |
| 🟩 | PRO-B5-AUT-020 | Secure cookie configuration | undefined |
| 🟩 | PRO-B5-AUT-021 | Permission matrix enforcement | undefined |
| 🟩 | PRO-B5-AUT-023 | Emergency access governance | undefined |
| 🟩 | PRO-B5-AUT-024 | Authentication anomaly monitoring | undefined |
| 🟩 | PRO-B5-EVD-001 | Resumable upload sessions | undefined |
| 🟩 | PRO-B5-EVD-002 | Upload authorization | undefined |
| 🟩 | PRO-B5-EVD-003 | Chunk integrity verification | undefined |
| 🟩 | PRO-B5-EVD-004 | Chunk ordering validation | undefined |
| 🟩 | PRO-B5-EVD-005 | Multipart upload recovery | undefined |
| 🟩 | PRO-B5-EVD-006 | File-signature validation | undefined |
| ⬛ | PRO-B5-EVD-007 | Upload malware scanning | undefined |
| 🟩 | PRO-B5-EVD-008 | Quarantine workflow | undefined |
| 🟩 | PRO-B5-EVD-009 | Evidence manifest generation | undefined |
| 🟩 | PRO-B5-EVD-010 | Evidence-session linkage | undefined |
| 🟩 | PRO-B5-EVD-011 | Evidence-incident linkage | undefined |
| 🟩 | PRO-B5-EVD-012 | Cryptographic integrity verification | undefined |
| 🟩 | PRO-B5-EVD-013 | Encryption at rest | undefined |
| 🟩 | PRO-B5-EVD-014 | Evidence key rotation | undefined |
| ⬛ | PRO-B5-EVD-015 | Storage-provider abstraction | undefined |
| 🟩 | PRO-B5-EVD-016 | Controlled evidence export | undefined |
| 🟩 | PRO-B5-EVD-017 | Temporary download authorization | undefined |
| 🟩 | PRO-B5-EVD-018 | Evidence access auditing | undefined |
| 🟨 | PRO-B5-EVD-019 | Evidence redaction | undefined |
| 🟩 | PRO-B5-EVD-020 | Retention enforcement | undefined |
| 🟩 | PRO-B5-EVD-021 | Legal-hold controls | undefined |
| 🟩 | PRO-B5-EVD-023 | Failed-upload recovery | undefined |
| 🟩 | PRO-B5-EVD-024 | Evidence backup restoration | undefined |
| 🟩 | PRO-B5-EVD-025 | Deletion propagation | undefined |
| 🟩 | PRO-B5-EVD-026 | Storage capacity monitoring | undefined |
| 🟩 | PRO-B5-EVD-027 | Evidence lifecycle state machine | undefined |
| 🟩 | PRO-B5-EVD-028 | Evidence provenance history | undefined |
| 🟩 | PRO-B5-MED-001 | Secure signaling authorization | undefined |
| ⬛ | PRO-B5-MED-002 | STUN/TURN configuration management | undefined |
| 🟩 | PRO-B5-MED-003 | TURN credential lifecycle | undefined |
| ⬛ | PRO-B5-MED-004 | ICE failure recovery | undefined |
| 🟩 | PRO-B5-MED-005 | Media connection health | undefined |
| 🟩 | PRO-B5-MED-006 | Stream teardown | undefined |
| 🟩 | PRO-B5-MED-007 | Reconnection backoff | undefined |
| 🟩 | PRO-B5-MED-008 | Stream quality telemetry | undefined |
| 🟩 | PRO-B5-MED-009 | Adaptive media quality | undefined |
| 🟩 | PRO-B5-MED-010 | Packet-loss monitoring | undefined |
| 🟩 | PRO-B5-MED-011 | Jitter monitoring | undefined |
| 🟩 | PRO-B5-MED-012 | Timestamp synchronization | undefined |
| 🟩 | PRO-B5-MED-013 | Multi-camera synchronization | undefined |
| 🟩 | PRO-B5-MED-014 | Stream ownership validation | undefined |
| 🟩 | PRO-B5-MED-015 | Device conflict detection | undefined |
| 🟩 | PRO-B5-MED-016 | Camera permission recovery | undefined |
| 🟩 | PRO-B5-MED-017 | Microphone permission recovery | undefined |
| 🟩 | PRO-B5-MED-018 | Screen-share failure recovery | undefined |
| 🟩 | PRO-B5-MED-019 | Network handover recovery | undefined |
| 🟩 | PRO-B5-MED-020 | Low-bandwidth degradation | undefined |
| 🟩 | PRO-B5-MED-021 | Live-view authorization | undefined |
| 🟩 | PRO-B5-MED-022 | Secondary-camera pairing security | undefined |
| 🟩 | PRO-B5-MED-023 | Secondary-camera pairing expiry | undefined |
| 🟩 | PRO-B5-MED-024 | Media capacity monitoring | undefined |
| 🟩 | PRO-B5-MED-025 | Media-provider outage handling | undefined |
| 🟩 | PRO-B5-MED-026 | Stream access audit | undefined |
| 🟩 | PRO-B5-MED-027 | Abandoned stream cleanup | undefined |
| 🟩 | PRO-B5-MED-028 | Browser capability diagnostics | undefined |
| 🟩 | PRO-B5-AIM-001 | Model registry | undefined |
| 🟩 | PRO-B5-AIM-003 | Model provenance verification | undefined |
| 🟩 | PRO-B5-AIM-004 | Model deployment approval | undefined |
| 🟩 | PRO-B5-AIM-005 | Model rollback | undefined |
| 🟩 | PRO-B5-AIM-006 | Inference request validation | undefined |
| 🟩 | PRO-B5-AIM-007 | Inference timeout enforcement | undefined |
| 🟩 | PRO-B5-AIM-008 | Inference concurrency controls | undefined |
| 🟩 | PRO-B5-AIM-009 | Inference queue backpressure | undefined |
| 🟩 | PRO-B5-AIM-010 | Model-serving health checks | undefined |
| ⬛ | PRO-B5-AIM-011 | CPU/GPU resource monitoring | undefined |
| 🟩 | PRO-B5-AIM-012 | Inference latency metrics | undefined |
| 🟩 | PRO-B5-AIM-013 | Confidence calibration evaluation | undefined |
| 🟩 | PRO-B5-AIM-014 | Threshold versioning | undefined |
| 🟩 | PRO-B5-AIM-015 | Model drift monitoring | undefined |
| 🟩 | PRO-B5-AIM-016 | False-positive review analytics | undefined |
| 🟩 | PRO-B5-AIM-017 | Human-review escalation | undefined |
| 🟩 | PRO-B5-AIM-018 | Model decision provenance | undefined |
| 🟩 | PRO-B5-AIM-019 | Dataset access governance | undefined |
| 🟩 | PRO-B5-AIM-020 | Sensitive inference data minimization | undefined |
| 🟩 | PRO-B5-AIM-021 | Inference-provider fallback | undefined |
| 🟩 | PRO-B5-AIM-022 | Provider outage handling | undefined |
| 🟩 | PRO-B5-AIM-023 | Real-time inference prioritization | undefined |
| 🟩 | PRO-B5-AIM-024 | Batch inference processing | undefined |
| 🟩 | PRO-B5-AIM-025 | AI cost attribution | undefined |
| 🟩 | PRO-B5-AIM-026 | Model fairness evaluation | undefined |
| 🟩 | PRO-B5-AIM-027 | Model error monitoring | undefined |
| 🟩 | PRO-B5-AIM-028 | AI feature kill switch | undefined |
| 🟩 | PRO-B5-INC-001 | Incident deduplication | undefined |
| 🟩 | PRO-B5-INC-002 | Event-to-incident correlation | undefined |
| 🟩 | PRO-B5-INC-003 | Incident state machine | undefined |
| 🟩 | PRO-B5-INC-004 | Incident severity policy | undefined |
| 🟩 | PRO-B5-INC-005 | Evidence completeness validation | undefined |
| 🟩 | PRO-B5-INC-006 | Reviewer assignment constraints | undefined |
| 🟩 | PRO-B5-INC-007 | Reviewer workload balancing | undefined |
| 🟩 | PRO-B5-INC-008 | Conflict-of-interest declaration | undefined |
| 🟩 | PRO-B5-INC-009 | Separation of decision duties | undefined |
| 🟩 | PRO-B5-INC-010 | Reviewer rationale records | undefined |
| 🟩 | PRO-B5-INC-011 | Candidate explanation workflow | undefined |
| 🟩 | PRO-B5-INC-012 | Appeal submission | undefined |
| 🟩 | PRO-B5-INC-013 | Appeal acknowledgment | undefined |
| 🟩 | PRO-B5-INC-014 | Appeal assignment | undefined |
| 🟩 | PRO-B5-INC-015 | Appeal outcome recording | undefined |
| 🟩 | PRO-B5-INC-016 | Decision reversal history | undefined |
| 🟩 | PRO-B5-INC-017 | Decision versioning | undefined |
| 🟩 | PRO-B5-INC-018 | Case reopening | undefined |
| 🟩 | PRO-B5-INC-019 | Duplicate appeal detection | undefined |
| 🟩 | PRO-B5-INC-020 | Evidence preservation during appeal | undefined |
| 🟩 | PRO-B5-INC-021 | Review deadline escalation | undefined |
| 🟩 | PRO-B5-INC-022 | Case closure validation | undefined |
| 🟩 | PRO-B5-INC-023 | Reviewer disagreement analytics | undefined |
| 🟩 | PRO-B5-INC-024 | Procedural fairness checklist | undefined |
| 🟩 | PRO-B5-INC-025 | Evidence access history | undefined |
| 🟩 | PRO-B5-INC-026 | Controlled case export | undefined |
| 🟩 | PRO-B5-NOT-001 | Notification template registry | undefined |
| 🟩 | PRO-B5-NOT-002 | Template versioning | undefined |
| 🟩 | PRO-B5-NOT-003 | Channel selection | undefined |
| 🟩 | PRO-B5-NOT-004 | Transactional notification outbox | undefined |
| 🟩 | PRO-B5-NOT-005 | Delivery receipt processing | undefined |
| 🟩 | PRO-B5-NOT-006 | Provider error normalization | undefined |
| 🟩 | PRO-B5-NOT-007 | Notification retry policies | undefined |
| 🟩 | PRO-B5-NOT-008 | Duplicate notification suppression | undefined |
| 🟩 | PRO-B5-NOT-009 | Notification status history | undefined |
| 🟩 | PRO-B5-NOT-010 | Scheduled notifications | undefined |
| 🟩 | PRO-B5-NOT-011 | Critical operational alerts | undefined |
| 🟩 | PRO-B5-NOT-012 | Technical interruption notices | undefined |
| 🟩 | PRO-B5-NOT-013 | Invigilator assignment notices | undefined |
| 🟩 | PRO-B5-NOT-014 | Appeal status notices | undefined |
| 🟩 | PRO-B5-NOT-015 | Security alert routing | undefined |
| 🟩 | PRO-B5-NOT-016 | Localization support | undefined |
| 🟩 | PRO-B5-NOT-017 | Safe notification redaction | undefined |
| ⬛ | PRO-B5-NOT-018 | Provider health monitoring | undefined |
| 🟩 | PRO-B5-NOT-019 | Notification cost monitoring | undefined |
| 🟩 | PRO-B5-NOT-020 | Fallback-channel policy | undefined |
| ⬜ | PRO-B5-UI-CAN-012 | Secondary-camera pairing | undefined |
| ⬜ | PRO-B5-UI-CAN-013 | Secondary-camera preview | undefined |
| ⬜ | PRO-B5-UI-CAN-014 | SEB verification page | undefined |
| ⬜ | PRO-B5-UI-CAN-022 | Emergency interruption workflow | undefined |
| ⬜ | PRO-B5-UI-CAN-024 | Session resumption confirmation | undefined |
| ⬛ | PRO-B5-UI-SUP-001 | Proctoring support queue | undefined |
| ⬛ | PRO-B5-UI-SUP-002 | Session diagnostic lookup | undefined |
| ⬛ | PRO-B5-UI-SUP-003 | Connectivity troubleshooting | undefined |
| ⬛ | PRO-B5-UI-SUP-004 | Device-check troubleshooting | undefined |
| ⬛ | PRO-B5-UI-SUP-005 | Upload failure diagnostics | undefined |
| ⬛ | PRO-B5-UI-SUP-006 | Integration error inspection | undefined |
| ⬛ | PRO-B5-UI-SUP-007 | Job failure inspection | undefined |
| ⬛ | PRO-B5-UI-SUP-008 | Notification delivery inspection | undefined |
| ⬛ | PRO-B5-UI-SUP-009 | Recovery request workflow | undefined |
| ⬛ | PRO-B5-UI-SUP-010 | Engineering escalation | undefined |
| ⬛ | PRO-B5-UI-SUP-011 | Resolution notes | undefined |
| ⬛ | PRO-B5-UI-SUP-012 | Service outage notices | undefined |
| ⬛ | PRO-B5-UI-SUP-013 | Support action audit | undefined |
| ⬛ | PRO-B5-INT-001 | OIDC integration adapter | undefined |
| 🟩 | PRO-B5-INT-002 | Candidate identity synchronization | undefined |
| 🟩 | PRO-B5-INT-003 | Examination schedule ingestion | undefined |
| ⬛ | PRO-B5-INT-004 | Eligibility verification adapter | undefined |
| ⬛ | PRO-B5-INT-005 | Policy retrieval adapter | undefined |
| 🟩 | PRO-B5-INT-006 | Session launch handoff | undefined |
| 🟩 | PRO-B5-INT-007 | Session outcome delivery | undefined |
| 🟩 | PRO-B5-INT-008 | Submission receipt integration | undefined |
| 🟩 | PRO-B5-INT-009 | Incident outcome integration | undefined |
| 🟩 | PRO-B5-INT-010 | Support-ticket adapter | undefined |
| 🟩 | PRO-B5-INT-011 | Notification adapter | undefined |
| ⬛ | PRO-B5-INT-012 | Media provider adapter | undefined |
| 🟩 | PRO-B5-INT-013 | Webhook signature validation | undefined |
| 🟩 | PRO-B5-INT-014 | Webhook replay protection | undefined |
| 🟩 | PRO-B5-INT-015 | Webhook retry and recovery | undefined |
| 🟩 | PRO-B5-INT-016 | Integration reconciliation | undefined |
| 🟩 | PRO-B5-INT-017 | Integration schema versioning | undefined |
| 🟩 | PRO-B5-INT-018 | Integration health monitoring | undefined |
| 🟩 | PRO-B5-INT-019 | Environment separation | undefined |
| 🟩 | PRO-B5-INT-020 | Integration credential rotation | undefined |
| 🟩 | PRO-B5-INT-021 | Integration contract testing | undefined |
| 🟩 | PRO-B5-INT-022 | Integration failure reporting | undefined |
| 🟩 | PRO-B5-SEC-001 | Broken-access-control audit | undefined |
| 🟩 | PRO-B5-SEC-002 | Injection protection | undefined |
| 🟩 | PRO-B5-SEC-003 | Cross-site scripting protection | undefined |
| 🟨 | PRO-B5-SEC-004 | CSRF assessment | undefined |
| 🟩 | PRO-B5-SEC-005 | SSRF protection | undefined |
| 🟩 | PRO-B5-SEC-006 | Safe redirect validation | undefined |
| 🟩 | PRO-B5-SEC-007 | Path traversal protection | undefined |
| 🟩 | PRO-B5-SEC-008 | Unsafe deserialization protection | undefined |
| 🟩 | PRO-B5-SEC-009 | Secret leakage detection | undefined |
| 🟩 | PRO-B5-SEC-010 | Sensitive response minimization | undefined |
| 🟩 | PRO-B5-SEC-011 | Rate-limit bypass testing | undefined |
| 🟩 | PRO-B5-SEC-012 | Replay-attack protection | undefined |
| 🟩 | PRO-B5-SEC-013 | Race-condition testing | undefined |
| 🟩 | PRO-B5-SEC-014 | Privilege-escalation testing | undefined |
| 🟩 | PRO-B5-SEC-015 | Session fixation protection | undefined |
| 🟩 | PRO-B5-SEC-016 | Upload vulnerability testing | undefined |
| 🟩 | PRO-B5-SEC-017 | Dependency vulnerability scanning | undefined |
| 🟩 | PRO-B5-SEC-018 | Secure error reporting | undefined |
| 🟩 | PRO-B5-SEC-019 | Key management controls | undefined |
| 🟩 | PRO-B5-SEC-020 | Backup access controls | undefined |
| 🟩 | PRO-B5-SEC-021 | Evidence access abuse detection | undefined |
| 🟩 | PRO-B5-SEC-022 | Security incident workflow | undefined |
| 🟩 | PRO-B5-SEC-023 | Privacy impact documentation | undefined |
| 🟩 | PRO-B5-SEC-024 | Data minimization controls | undefined |
| 🟩 | PRO-B5-SEC-025 | Retention policy enforcement | undefined |
| 🟩 | PRO-B5-SEC-026 | Environment isolation | undefined |
| 🟩 | PRO-B5-SEC-027 | Administrative step-up authentication | undefined |
| 🟩 | PRO-B5-SEC-028 | Audit log integrity verification | undefined |
| 🟩 | PRO-B5-SEC-029 | Breach response readiness | undefined |
| 🟩 | PRO-B5-SEC-030 | Vendor integration risk review | undefined |
| 🟩 | PRO-B5-OBS-001 | Structured application logging | undefined |
| 🟩 | PRO-B5-OBS-002 | Correlation-aware logs | undefined |
| ⬛ | PRO-B5-OBS-003 | Distributed tracing | undefined |
| 🟩 | PRO-B5-OBS-004 | Service metrics collection | undefined |
| 🟩 | PRO-B5-OBS-005 | API latency monitoring | undefined |
| ⬛ | PRO-B5-OBS-006 | Database pool monitoring | undefined |
| 🟩 | PRO-B5-OBS-007 | Queue depth monitoring | undefined |
| 🟩 | PRO-B5-OBS-008 | Worker health monitoring | undefined |
| 🟩 | PRO-B5-OBS-009 | Media health monitoring | undefined |
| 🟩 | PRO-B5-OBS-010 | AI inference monitoring | undefined |
| 🟩 | PRO-B5-OBS-011 | Upload failure monitoring | undefined |
| 🟩 | PRO-B5-OBS-012 | Storage growth monitoring | undefined |
| 🟩 | PRO-B5-OBS-013 | Backup freshness monitoring | undefined |
| 🟩 | PRO-B5-OBS-014 | Notification failure monitoring | undefined |
| 🟩 | PRO-B5-OBS-015 | Integration failure monitoring | undefined |
| 🟩 | PRO-B5-OBS-016 | Security event monitoring | undefined |
| 🟩 | PRO-B5-OBS-017 | Service-level indicators | undefined |
| 🟩 | PRO-B5-OBS-018 | Service-level objectives | undefined |
| 🟩 | PRO-B5-OBS-019 | Alert deduplication | undefined |
| 🟩 | PRO-B5-OBS-020 | Alert escalation | undefined |
| 🟩 | PRO-B5-OBS-021 | Operational runbooks | undefined |
| 🟩 | PRO-B5-OBS-022 | Safe diagnostic export | undefined |
| 🟩 | PRO-B5-OBS-023 | Maintenance status monitoring | undefined |
| 🟩 | PRO-B5-OBS-024 | Production readiness checks | undefined |
| 🟩 | PRO-B5-PERF-001 | Baseline performance benchmarks | undefined |
| ⬛ | PRO-B5-PERF-002 | Database connection sizing | undefined |
| 🟩 | PRO-B5-PERF-003 | Queue backpressure testing | undefined |
| 🟩 | PRO-B5-PERF-004 | API concurrency testing | undefined |
| 🟩 | PRO-B5-PERF-005 | CPU and memory profiling | undefined |
| 🟩 | PRO-B5-PERF-006 | Evidence upload throughput testing | undefined |
| ⬛ | PRO-B5-PERF-007 | Media relay load testing | undefined |
| 🟩 | PRO-B5-PERF-008 | AI inference capacity testing | undefined |
| 🟩 | PRO-B5-PERF-009 | Invigilator dashboard load testing | undefined |
| ⬛ | PRO-B5-PERF-010 | Database index performance testing | undefined |
| 🟩 | PRO-B5-PERF-011 | Bounded memory verification | undefined |
| ⬛ | PRO-B5-PERF-012 | Connection leak testing | undefined |
| 🟩 | PRO-B5-PERF-013 | Stateless service scaling | undefined |
| 🟩 | PRO-B5-PERF-014 | Shared-state consistency testing | undefined |
| 🟩 | PRO-B5-PERF-015 | Cache correctness testing | undefined |
| 🟩 | PRO-B5-PERF-016 | Load shedding | undefined |
| 🟩 | PRO-B5-PERF-017 | Resource quota enforcement | undefined |
| 🟩 | PRO-B5-PERF-018 | Soak testing | undefined |
| 🟩 | PRO-B5-PERF-019 | Failure-under-load testing | undefined |
| 🟩 | PRO-B5-PERF-020 | Capacity report generation | undefined |
| 🟩 | PRO-B5-DEP-001 | Reproducible build pipeline | undefined |
| 🟩 | PRO-B5-DEP-002 | Lockfile verification | undefined |
| 🟩 | PRO-B5-DEP-003 | Environment configuration validation | undefined |
| 🟩 | PRO-B5-DEP-004 | Container security hardening | undefined |
| 🟩 | PRO-B5-DEP-005 | CI quality gates | undefined |
| 🟩 | PRO-B5-DEP-006 | Deployment smoke tests | undefined |
| ⬛ | PRO-B5-DEP-007 | Database migration orchestration | undefined |
| 🟩 | PRO-B5-DEP-008 | Release version tracking | undefined |
| ⬛ | PRO-B5-DEP-009 | Rollback procedures | undefined |
| 🟩 | PRO-B5-DEP-010 | Feature-flag rollout | undefined |
| 🟩 | PRO-B5-DEP-011 | Secret injection | undefined |
| 🟩 | PRO-B5-DEP-012 | TLS certificate monitoring | undefined |
| ⬛ | PRO-B5-DEP-013 | Encrypted backup scheduling | undefined |
| 🟩 | PRO-B5-DEP-014 | Recovery-point objective definition | undefined |
| 🟩 | PRO-B5-DEP-015 | Recovery-time objective definition | undefined |
| 🟩 | PRO-B5-DEP-016 | Disaster recovery runbook | undefined |
| 🟩 | PRO-B5-DEP-017 | Storage-provider recovery | undefined |
| 🟩 | PRO-B5-DEP-018 | Database outage recovery | undefined |
| 🟩 | PRO-B5-DEP-019 | Post-recovery reconciliation | undefined |
| 🟩 | PRO-B5-DEP-020 | Disaster recovery drills | undefined |
| 🟩 | PRO-B5-QA-001 | Existing test baseline | undefined |
| 🟩 | PRO-B5-QA-002 | Feature-code traceability tests | undefined |
| 🟨 | PRO-B5-QA-003 | Unit-test expansion | undefined |
| 🟩 | PRO-B5-QA-004 | API integration tests | undefined |
| 🟩 | PRO-B5-QA-005 | Authorization regression tests | undefined |
| 🟩 | PRO-B5-QA-006 | Session lifecycle tests | undefined |
| 🟩 | PRO-B5-QA-007 | Duplicate submission tests | undefined |
| 🟩 | PRO-B5-QA-008 | Evidence integrity tests | undefined |
| 🟩 | PRO-B5-QA-009 | Retention and deletion tests | undefined |
| 🟩 | PRO-B5-QA-010 | Incident workflow tests | undefined |
| 🟩 | PRO-B5-QA-011 | Appeal workflow tests | undefined |
| 🟩 | PRO-B5-QA-012 | Notification retry tests | undefined |
| 🟩 | PRO-B5-QA-013 | Event replay tests | undefined |
| 🟩 | PRO-B5-QA-014 | Worker crash-recovery tests | undefined |
| 🟩 | PRO-B5-QA-015 | Media interruption tests | undefined |
| 🟩 | PRO-B5-QA-016 | AI outage tests | undefined |
| 🟩 | PRO-B5-QA-017 | Integration outage tests | undefined |
| ⬛ | PRO-B5-QA-018 | Database recovery tests | undefined |
| ⬛ | PRO-B5-QA-019 | Browser workflow tests | undefined |
| ⬛ | PRO-B5-QA-020 | Accessibility tests | undefined |
| ⬛ | PRO-B5-QA-021 | Browser compatibility tests | undefined |
| 🟩 | PRO-B5-QA-022 | Concurrency tests | undefined |
| 🟩 | PRO-B5-QA-023 | Load and soak tests | undefined |
| 🟩 | PRO-B5-QA-024 | Backup restoration tests | undefined |
| 🟩 | PRO-B5-QA-025 | Migration tests | undefined |
| 🟩 | PRO-B5-QA-026 | Security regression tests | undefined |
| 🟩 | PRO-B5-QA-027 | Dependency scanning | undefined |
| 🟩 | PRO-B5-QA-028 | Test environment data isolation | undefined |
| 🟩 | PRO-B5-QA-029 | Test result provenance | undefined |
| 🟩 | PRO-B5-QA-030 | Regression comparison | undefined |
| 🟩 | PRO-B5-QA-031 | Acceptance-criteria verification | undefined |
| 🟩 | PRO-B5-QA-032 | Test failure classification | undefined |
| 🟩 | PRO-B5-UX-018 | Client-secret prevention | undefined |
| 🟩 | PRO-B5-UX-019 | Route-permission consistency | undefined |
| 🟩 | PRO-B5-OPS-001 | Operational runbook registry | undefined |
| 🟩 | PRO-B5-OPS-002 | Incident response ownership | undefined |
| 🟩 | PRO-B5-OPS-003 | Service outage communication | undefined |
| 🟩 | PRO-B5-OPS-004 | Configuration change auditing | undefined |
| 🟩 | PRO-B5-OPS-005 | Feature-flag audit | undefined |
| 🟩 | PRO-B5-OPS-006 | External dependency register | undefined |
| 🟩 | PRO-B5-OPS-007 | Operational maintenance records | undefined |
| 🟩 | PRO-B5-OPS-008 | Recovery drill history | undefined |
| 🟩 | PRO-B5-OPS-009 | Capacity planning records | undefined |
| 🟩 | PRO-B5-OPS-010 | Residual risk register | undefined |
