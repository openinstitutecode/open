# Batch 8 handover

Batch 8 continues the MEASUR proctoring subsystem from `measur-proctoring-batch7.zip`. **136 features were built, each with its own service** in `src/services/b8/` (`PRO-B8-<AREA>-<NNN>.<slug>.js`), routes in `src/api/routes-b8.js`, tables in `migrations/009_batch8.sql`, and a passing test that names it (`tests/batch8-*.test.js`). The full suite is **484 of 484** passing (it was 343 at the start of the batch).

## The new colour: BLUE

| Colour | Meaning |
|---|---|
| 🟩 GREEN | built and verified by a passing test, nothing left unexercised |
| 🟦 **BLUE (new)** | the back end behind a browser page is built and **tested through the API**, but **the page has never been opened in a browser** |
| ⬛ BLACK | fully built, but part of what it claims could not be exercised here (no PostgreSQL, no real provider, no real device) |
| 🟨 YELLOW | partial |
| ⬜ BLANK | not built |

BLUE is not "untested": every BLUE feature has API tests that pass. It means the one thing not done is looking at the page in a real browser, which could not be done here (no browser, no network). Each service's `limitations` says what that leaves open. If you want BLUE rows turned GREEN, open the four pages below once in Chrome, Edge and Firefox and check each section.

## What was built

| Area | Built | Green | Blue | Black | Yellow |
|---|---|---|---|---|---|
| DB | 2 | 0 | 0 | 2 | 0 |
| SES | 2 | 0 | 0 | 2 | 0 |
| AUT | 1 | 0 | 0 | 1 | 0 |
| EVD | 1 | 1 | 0 | 0 | 0 |
| AIM | 1 | 0 | 0 | 0 | 1 |
| CAN | 29 | 0 | 29 | 0 | 0 |
| INV | 28 | 0 | 28 | 0 | 0 |
| ADM | 42 | 0 | 42 | 0 | 0 |
| REV | 12 | 0 | 12 | 0 | 0 |
| UX | 18 | 0 | 18 | 0 | 0 |
| **Total** | **136** | **1** | **129** | **5** | **1** |

Pages (all four use the shared `public/app/ui8.js`; they are data-driven, one section per feature endpoint, and a test proves every section calls a route that exists with the same method):

- `/app/review.html` reviewer workspace (REV)
- `/app/desk.html` invigilator desk (INV)
- `/app/console.html` administrator console (ADM)
- `/app/me.html` candidate hub (CAN, including the public privacy and browser pages)

## Things this batch found and fixed in earlier work

The new UX audits (UX-001 to UX-006) read the real pages. They found problems that earlier batches had missed, and they were fixed: eight form controls in `admin.js` and `support.js` had no accessible name, and none of the four older pages showed a loading state. `common.js` now has `withLoading`, and the pages use it. The authorization matrix (AUT-022) compared every route's declared permission with the permissions table across the whole server and found no disagreement.

The appeal model is worth knowing: the existing appeals service takes an appeal on a **closed** case while the appeal window is open. Case closure (REV-012) therefore does not wait for the window to pass; it requires that an appeal deadline has been set. Four older tests changed because the route count grew (the security sweep now re-issues its token as it goes) and because migration 009 now exists.

## BLUE rows (back end tested, page not opened in a browser)

- **UI-CAN-001** Candidate session dashboard (`b8CanDashboard`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-002** Session instructions (`b8CanInstructions`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-003** Policy disclosure (`b8CanDisclosure`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-004** Accommodation confirmation (`b8CanAccommodation`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-005** Identity verification (`b8CanIdentity`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-006** Identity failure recovery (`b8CanIdentityHelp`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-007** Equipment compatibility checker (`b8CanEquipment`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-008** Camera troubleshooting (`b8CanCameraHelp`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-009** Microphone troubleshooting (`b8CanMicHelp`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-010** Screen-sharing permissions (`b8CanScreenHelp`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-011** Network diagnostic page (`b8CanNetwork`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-015** Preflight checklist (`b8CanPreflight`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-016** Session waiting room (`b8CanWaiting`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-017** Session readiness confirmation (`b8CanReadiness`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-018** Active session status (`b8CanActive`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-019** Warning history (`b8CanWarnings`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-020** Pause or extension request (`b8CanRequests`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-021** Technical support request (`b8CanSupport`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-023** Reconnection recovery page (`b8CanReconnect`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-025** Submission progress page (`b8CanSubmitProgress`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-026** Submission receipt page (`b8CanReceipt`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-027** Session completion page (`b8CanCompletion`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-028** Candidate explanation form (`b8CanExplanation`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-029** Appeal submission page (`b8CanAppeal`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-030** Appeal status page (`b8CanAppealStatus`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-031** Privacy information page (`b8CanPrivacyInfo`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-032** Accessibility support page (`b8CanAccessibility`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-033** Browser compatibility help (`b8CanBrowserHelp`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-CAN-034** Evidence-processing status (`b8CanEvidenceStatus`): The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used.
- **UI-INV-001** Invigilator dashboard (`b8InvDashboard`): The summary (counts, attention list, deadlines) is tested through the API; the dashboard page was NOT opened in a browser.
- **UI-INV-002** Assigned session list (`b8InvSessions`): Scoping, validated filters, sorting and paging are tested through the API; the list page was NOT opened in a browser.
- **UI-INV-003** Live session status board (`b8InvBoard`): Tile content, grouping and staleness stamping are tested through the API; the board page and its refresh loop were NOT run in a browser.
- **UI-INV-004** Candidate roster (`b8InvRoster`): Roster joining, absence detection and the assigned-exam rule are tested through the API; the roster page was NOT opened in a browser.
- **UI-INV-005** Waiting-room controls (`b8InvWaiting`): Readiness listing and the admit / hold / refuse rules are tested through the API; the controls were NOT used in a browser.
- **UI-INV-006** Live camera wall (`b8InvWall`): The tile plan (who is shown, at what quality, within the viewer's bandwidth) is tested through the API; real video subscription and layout (public/invigilator-wall.js) were NOT run in a browser.
- **UI-INV-007** Secondary-camera monitor (`b8InvSecondary`): Device and stream status derivation is tested through the API with seeded rows; the monitor page and the live second-camera video were NOT run in a browser.
- **UI-INV-008** Screen-view panel (`b8InvScreen`): Share state, loss history and totals are tested through the API with seeded rows; the live screen video and the panel page were NOT run in a browser.
- **UI-INV-009** Candidate session timeline (`b8InvTimeline`): Merging, category filters and cursor paging are tested through the API; the timeline page was NOT opened in a browser.
- **UI-INV-010** Real-time alert queue (`b8InvAlerts`): Queue ordering, incremental polling and disposal rules are tested through the API; live refresh and sound/visual cues in the page were NOT run in a browser.
- **UI-INV-011** Explainable risk panel (`b8InvRisk`): Explanations are built from stored alert data and tested through the API; the panel was NOT opened in a browser. Wording of explanations for real detector output depends on the detectors, which were not run here.
- **UI-INV-012** Evidence viewer (`b8InvEvidence`): Listing and the audited, purpose-bound open are tested through the API with seeded evidence; media playback in the page was NOT run in a browser.
- **UI-INV-013** Evidence integrity indicator (`b8InvIntegrity`): Verification outcomes (intact, broken chain, digest mismatch) are tested through the API with real sealed evidence and a deliberately altered event; the indicator in the page was NOT opened in a browser.
- **UI-INV-014** Technical interruption queue (`b8InvInterruptions`): Combining and ageing of interruptions, device problems and technical pause requests is tested through the API; the queue page was NOT opened in a browser.
- **UI-INV-015** Candidate messaging (`b8InvMessaging`): Template listing, the per-candidate rate limit and the addition checks are tested through the API; the message form was NOT used in a browser.
- **UI-INV-016** Pause and resume controls (`b8InvPause`): State reporting, decision rules and resume guards are tested through the API; the controls were NOT used in a browser.
- **UI-INV-017** Escalation and handover (`b8InvEscalation`): The escalation inbox (raise, take, resolve) and the handover wrapper are tested through the API; the pages were NOT used in a browser. Paging a person (SMS, pager) is the notification service and was not exercised.
- **UI-INV-018** Reviewer notes (`b8InvNotes`): Note rules and visibility are tested through the API; the notes panel was NOT used in a browser. The personal-details check is a word list, not understanding of text.
- **UI-INV-019** Incident creation and triage (`b8InvTriage`): Triage scoring, linked-item checks and creation through the case service are tested through the API; the form was NOT used in a browser.
- **UI-INV-020** Case assignment (`b8InvAssign`): Eligibility screening, workload ordering and assignment are tested through the API; the page was NOT used in a browser.
- **UI-INV-021** Evidence bookmarking (`b8InvBookmarks`): Validation, near-duplicate detection and listing are tested through the API; bookmarking from a playing recording was NOT done in a browser.
- **UI-INV-022** Review checklist (`b8InvChecklist`): Item rules (some derived from the record, some ticked by hand) are tested through the API; the checklist page was NOT used in a browser.
- **UI-INV-023** Candidate explanation viewer (`b8InvExplanations`): Timing flags and access rules are tested through the API; the viewer page was NOT opened in a browser.
- **UI-INV-024** Incident finding form (`b8InvFinding`): Pre-checks and recording through the findings service are tested through the API; the form was NOT used in a browser.
- **UI-INV-025** Connection-health dashboard (`b8InvConnection`): Grading from stored samples is tested through the API with seeded measurements; real network behaviour was not observed and the page was NOT opened in a browser.
- **UI-INV-026** Invigilator workload dashboard (`b8InvWorkload`): Load, response time and rebalancing advice are tested through the API with seeded assignments; the page was NOT opened in a browser.
- **UI-INV-027** Supervisor oversight dashboard (`b8InvOversight`): Coverage, unattended-alert and open-escalation detection are tested through the API; the page was NOT opened in a browser.
- **UI-INV-028** Intervention audit history (`b8InvInterventions`): Merging of warnings, pause decisions, escalations and audit actions is tested through the API; the history page was NOT opened in a browser.
- **UI-ADM-001** Proctoring service overview (`b8AdmOverview`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-002** Dependency health dashboard (`b8AdmDeps`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-003** Feature implementation register (`b8AdmRegister`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-004** Proctoring policy editor (`b8AdmPolicyEditor`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-005** Policy version comparison (`b8AdmPolicyDiff`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-006** Policy preview and validation (`b8AdmPolicyPreview`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-007** Policy activation and rollback (`b8AdmPolicyActivation`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-008** Proctoring template management (`b8AdmTemplates`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-009** Device compatibility configuration (`b8AdmDeviceRules`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-010** SEB configuration management (`b8AdmSeb`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-011** Trusted-origin management (`b8AdmOrigins`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-012** Camera policy management (`b8AdmCameraPolicy`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-013** Secondary-camera policy management (`b8AdmSecondaryPolicy`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-014** Accommodation administration (`b8AdmAccommodations`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-015** Identity review queue (`b8AdmIdentityQueue`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-016** Identity appeal management (`b8AdmIdentityAppeals`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-017** Incident governance settings (`b8AdmIncidentGov`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-018** Evidence retention configuration (`b8AdmRetention`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-019** Privacy request management (`b8AdmPrivacy`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-020** Deletion verification dashboard (`b8AdmDeletion`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-021** Key and certificate status (`b8AdmKeyCerts`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-022** Integration configuration (`b8AdmIntegrationConfig`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-023** Integration failure queue (`b8AdmIntegFailures`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-024** Webhook delivery history (`b8AdmWebhooks`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-025** Notification provider configuration (`b8AdmNotifProviders`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-026** Background job dashboard (`b8AdmJobs`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-027** Dead-letter queue console (`b8AdmDeadLetters`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-028** AI model registry interface (`b8AdmModels`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-029** AI threshold management (`b8AdmThresholds`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-030** AI performance dashboard (`b8AdmAiPerformance`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-031** Evidence storage dashboard (`b8AdmStorage`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-032** Backup and restore dashboard (`b8AdmBackups`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-033** Audit report generator (`b8AdmAuditReport`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-034** Security events dashboard (`b8AdmSecurityEvents`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-035** Operational alert console (`b8AdmOpsAlerts`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-036** Performance dashboard (`b8AdmPerformance`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-037** Cost and resource dashboard (`b8AdmCosts`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-038** Release and feature-flag controls (`b8AdmReleases`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-039** Maintenance mode controls (`b8AdmMaintenance`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-040** Configuration drift dashboard (`b8AdmDrift`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-041** Disaster recovery dashboard (`b8AdmRecovery`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-ADM-042** Administrative access history (`b8AdmAccessHistory`): The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser.
- **UI-REV-001** Reviewer work queue (`b8RevQueue`): The queue (independence exclusions, due dates, ordering, filters) is tested through the API; the reviewer page (public/app/review.html) was NOT opened in a browser.
- **UI-REV-002** Evidence completeness workspace (`b8RevCompleteness`): Checks are tested through the API with seeded cases; the workspace page was NOT opened in a browser.
- **UI-REV-003** Incident review workspace (`b8RevWorkspace`): The case bundle, pseudonymisation and view logging are tested through the API; the workspace page was NOT opened in a browser.
- **UI-REV-004** Conflict-of-interest declaration (`b8RevConflicts`): Detection and the refusal of a false "no conflict" declaration are tested through the API; the declaration page was NOT opened in a browser. Relationships the system cannot see (family, friendship) still depend on the reviewer.
- **UI-REV-005** Independent appeal workspace (`b8RevAppeal`): Independence rules, blinding and the case bundle are tested through the API; the appeal page was NOT opened in a browser. The appeal decision itself is recorded by the existing appeals service.
- **UI-REV-006** Decision history viewer (`b8RevDecisions`): Version chain, diffs and reversal marking are tested through the API; the viewer page was NOT opened in a browser.
- **UI-REV-007** Case comparison interface (`b8RevCompare`): Similarity, difference listing and the inconsistency flag are tested through the API with seeded cases; the comparison page was NOT opened in a browser. Similarity is a transparent overlap of rules and event types, not a judgement of merit.
- **UI-REV-008** Procedural fairness checklist (`b8RevFairness`): Computed checks and the sign-off rules are tested through the API; the checklist page was NOT opened in a browser.
- **UI-REV-009** Evidence access audit viewer (`b8RevAccessAudit`): Access listing, flags and summaries are tested through the API with seeded access logs; the viewer page was NOT opened in a browser.
- **UI-REV-010** Compliance report viewer (`b8RevCompliance`): Metrics and their definitions are tested through the API with seeded cases; the report page was NOT opened in a browser. Legal sufficiency for the Kenya Data Protection Act needs counsel.
- **UI-REV-011** Controlled report export (`b8RevExport`): Purpose, rate limit, expiry, download cap, pseudonymisation and the digest are tested through the API; the export page was NOT opened in a browser.
- **UI-REV-012** Case closure workspace (`b8RevClosure`): Readiness rules and closing are tested through the API; the closure page was NOT opened in a browser. Portal notification of the outcome is the existing outcome-release service (not called from here).
- **UX-001** Responsive layout verification (`b8UxResponsive`): A static audit of page markup and stylesheets (viewport declaration, fluid widths, media queries, overflow guards). No page was rendered at real viewport sizes, so visual overflow and wrapping are untested.
- **UX-002** Accessible form labels (`b8UxLabels`): A static audit of HTML and of the h("input", ...) calls in page scripts. Real screen-reader output (NVDA, JAWS, VoiceOver) was not heard.
- **UX-003** Keyboard navigation (`b8UxKeyboard`): A static audit (click handlers on non-interactive elements, positive tabindex, links without href, skip link, dialog Escape handling). Tab order and focus movement were not exercised in a browser.
- **UX-004** Visible focus indicators (`b8UxFocus`): A static audit of stylesheets (outline removal, :focus-visible rules, focus-ring contrast computed from the declared colours). No browser rendered a focus ring, and colours set by script are not seen.
- **UX-005** Accessible status announcements (`b8UxAnnouncements`): Message wording and the static audit (live regions present, announce() used after asynchronous work) are tested. No screen reader was run, so how each message is spoken is untested.
- **UX-006** Consistent loading states (`b8UxLoading`): The timing policy and the static audit (pages call the API through the shared loading wrapper) are tested. How the spinner looks and feels was not seen in a browser.
- **UX-007** Empty-state handling (`b8UxEmpty`): The classification (never had data / filtered out / not permitted / failed to load) and its wording are tested through the API; how an empty panel looks was not seen in a browser.
- **UX-008** Recoverable error states (`b8UxErrors`): The mapping from API errors to a recovery action, and the back-off schedule, are tested through the API; the error panel was not seen in a browser.
- **UX-009** Form validation (`b8UxValidation`): Rules and messages are tested through the API and are served to the page so both validate identically; the page code that shows messages beside fields was not run in a browser.
- **UX-010** Duplicate-submit prevention (`b8UxDuplicateSubmit`): The claim-once protocol is tested through the API including parallel claims; the page code that disables the button and sends the token was not run in a browser.
- **UX-011** Destructive-action confirmation (`b8UxConfirm`): The request / typed-phrase / one-time consume protocol is tested through the API; the confirmation dialog was not seen in a browser. Wiring every destructive route to demand a confirmation id is a per-route decision not made here.
- **UX-012** Expired-authentication recovery (`b8UxAuthRecovery`): Expiry stages and the return-path rules are tested through the API; the sign-in redirect and draft restore were not run in a browser, and there is no live identity provider here to sign the person back in.
- **UX-013** Permission-denied handling (`b8UxDenied`): Guidance generation is tested through the API; the access-denied panel was not seen in a browser.
- **UX-014** Stale-data indication (`b8UxStale`): Freshness classification and the stamped envelope are tested through the API; the "last updated" banner was not seen in a browser.
- **UX-015** Pagination and filtering (`b8UxFilters`): Query normalisation, strict paging and saved filters are tested through the API; the filter bar was not seen in a browser.
- **UX-016** Safe form-state preservation (`b8UxFormState`): Draft storage rules (versioning, size, forbidden fields, expiry) are tested through the API; restoring a draft into a page after reload was not run in a browser. Exam answers are NOT stored here: they use the answer autosave.
- **UX-017** Consistent status labels (`b8UxStatusLabels`): The label catalogue and its completeness check against the database enumerations are tested; how labels render (colour, symbol) in each page was not seen in a browser.
- **UX-020** Frontend error telemetry (`b8UxTelemetry`): Scrubbing, grouping and counting are tested through the API with synthetic reports; the browser reporter (public/app/ui8.js) was not run, so real error shapes from real browsers are untested.

## BLACK rows (could not be exercised here)

- **DB-014** Backup verification (`b8BackupVerify`): Verification of encrypted backups written by this system is tested with real backups, including a tampered file and a missing table. Verification of a PostgreSQL pg_dump backup is not done here.
- **DB-015** Restore verification (`b8RestoreVerify`): The drill restores a real encrypted backup into a scratch SQLite database and counts every table. Restoring into PostgreSQL (types, sequences, constraints, extensions) is not exercised here and is the part still needing a staging run.
- **SES-002** Idempotent session creation (`b8SessionGuard`): The race check is exercised against the real entry path with parallel calls on the single-connection SQLite adapter. PostgreSQL with many connections and real network timing was not exercised.
- **SES-020** Session termination cleanup (`b8TerminationCleanup`): Cleanup is tested on real sessions with rooms, pairings, devices, interruptions and requests, and it is idempotent. Third-party video rooms (external provider) are only listed, not closed: that needs the provider.
- **AUT-022** Authorization regression tests (`b8AuthzRegression`): Compares the route table with the permissions table and probes the real access service. It does not send HTTP requests with real tokens through the server, and it cannot see authorization rules written inside individual handlers.

## Partial

- **AIM-002** Model version pinning (`b8ModelPinGate`): The gate (pin match, digest match, approval present, every decision recorded) is tested. It is not yet called from the inference path itself: whoever runs a model must call assertAllowed first, and that wiring was not changed here.

## Still to do from earlier batches (unchanged by this batch)

The five Batch 7 services that are complete but not yet called from any request path are still not wired: `b7FieldEncryption`, `b7ServiceAuth`, `b7InferenceValidation`, `b7ProviderFallback`, `b7SessionFixation`. The model pin gate (AIM-002) must also be called by whatever runs a model: it is a gate, and nothing calls it yet.

## New configuration

`PROCTOR_BACKUP_DIR` (already documented) is now also read by the backup dashboard and the backup and restore checks, which refuse paths outside it. `PROCTOR_REGISTER_DIR` (optional) points the feature register page at a folder of `BATCH*_FEATURE_REGISTER.json` files. `PROCTOR_TZ` (optional, default `Africa/Nairobi`) sets the clock used to flag out-of-hours evidence access.

## Assumptions to confirm

Evidence access purposes must look like `integrity_review: <reason>` (the existing access service enforces this); the desk page's evidence form says so. The privacy information page reads the processor register (`vendors`); retention days are shown only if a `retention_classes` table exists, otherwise the page says the period is in the institution's policy. The browser-help page lists only what an administrator has set in the device rules.

## How to continue

`docs/BATCH9_PLAN.md` lists what is left. Start with `npm test`, then open the four pages in a browser. The remaining unbuilt rows are secondary-camera pairing and preview pages, SEB verification and the candidate's explanation upload.
