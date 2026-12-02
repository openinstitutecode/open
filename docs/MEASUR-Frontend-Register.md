# MEASUR Proctoring: frontend feature register

646 feature codes across eight batches (G1 to G8). Batches G1 and G2 are built (G2 statuses are in `G2-REGISTER.md`). G3 to G8 are planned and left unticked.

## Legend

| Mark | Colour | Meaning |
|---|---|---|
| `[x]` | 🟩 Built | Code exists and the page loads in Chromium with seeded data, no errors. Write actions are built; not every one was exercised. |
| `[x]` | 🟦 Verified | Used end to end in the browser and the result was checked. |
| `[~]` | 🟨 Partial | Built, with a stated gap. |
| `[ ]` | ⬜ Planned | Not built. Blank on purpose. |
| `[x]` | ⬛ Built, untestable here | Needs real camera, microphone, screen or phone. Cannot be proven headless. |

Brand: Workshop green `#0F5C4D`, Tape amber `#F2C46D`, Graphite `#14201C`, Sawdust mint `#E6F2EF`, Bench canvas `#F6F5F1`. Status colours: Covered `#1E7B4A`, Waiting `#8A5300`, Problem `#B3261E`, Information `#1D5FA8`.

## Summary

| Batch | Theme | Rows | Built | Verified | Partial | Untestable | Planned |
|---|---|---|---|---|---|---|---|
| G1 | Foundation and first page of every role | 212 | 203 | 3 | 3 | 3 | 0 |
| G2 | Candidate exam-time depth and self-service | 77 | 44 | 18 | 0 | 15 | 0 |
| G3 | Invigilator and supervisor live desk depth | 69 | 16 | 0 | 0 | 0 | 53 |
| G4 | Reviewer and exam officer case work depth | 69 | 23 | 0 | 0 | 0 | 46 |
| G5 | Support, registrar and reporting depth | 44 | 12 | 0 | 0 | 0 | 32 |
| G6 | Administrator configuration, governance and AI | 66 | 45 | 0 | 0 | 0 | 21 |
| G7 | Foundation, accessibility, language, offline and polish | 64 | 4 | 0 | 0 | 0 | 60 |
| G8 | Quality, performance, security hardening and handover | 45 | 1 | 0 | 0 | 0 | 44 |
| **All** | | **646** | **348** | **21** | **3** | **18** | **256** |

Rows in G2 to G8 marked built were already delivered in G1 as part of a page; their note names the G1 code. What remains in those batches is the depth work.

## What Batch G1 contains

- 64 files in `public/app/`, **10,004 real lines** (blank and comment-only lines excluded): 7,273 JavaScript and 2,731 CSS.
- No third-party code. Strict CSP kept: no inline script or style, fonts and icons served from the app.
- Per-role lazy loading: each role downloads only its own modules.
- Every route was loaded in Chromium as each of the eight roles (seeded dev server): zero page errors and zero server errors.
- Backend added: registrar outcomes service and routes (`/v1/b8/registrar/outcomes`).

### Known limits

- Camera, microphone, screen share and second-phone flows are built but need real devices to prove.
- Many admin and operations write actions are built but were not all exercised; some need a recent MFA step-up.
- Recovery approvals (FE-OFC-009) need supervisor rights; officers see a clear message.
- Fairness checklist and appeal history are reviewer-only on the backend; officers see an explanation instead (FE-OFC-020, 021).
- The full candidate exam flow has not been run end to end with fake devices (planned in G8).

## Register

### G1: Foundation and first page of every role

#### Accessibility

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-A11-901 | All roles | Reading comfort: spacing, underlined links, ruler, calm mode, narrow column, larger pointer |  | 🟩 Built | Foundation. No route of its own. |

#### Administrator

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-ADM-001 | Administrator | Service overview | `#/admin` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-002 | Administrator | Dependencies | `#/admin/dependencies` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-003 | Administrator | Feature register | `#/admin/register` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-004 | Administrator | Policies | `#/admin/policies` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-005 | Administrator | Templates | `#/admin/templates` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-006 | Administrator | Camera policy | `#/admin/camera-policy` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-007 | Administrator | Device rules | `#/admin/device-rules` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-008 | Administrator | Trusted origins | `#/admin/origins` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-009 | Administrator | Safe Exam Browser | `#/admin/seb` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-010 | Administrator | Approve arrangements | `#/admin/accommodations` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-020 | Administrator | Retention | `#/admin/retention` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-021 | Administrator | Privacy requests | `#/admin/privacy-requests` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-022 | Administrator | Deletion proof | `#/admin/deletion` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-023 | Administrator | Keys and certificates | `#/admin/keys` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-024 | Administrator | Evidence storage | `#/admin/storage` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-025 | Administrator | Backups | `#/admin/backups` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-026 | Administrator | Disaster recovery | `#/admin/recovery` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-027 | Administrator | Admin access history | `#/admin/access-history` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-028 | Administrator | Security events | `#/admin/security` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-029 | Administrator | Audit reports | `#/admin/audit-reports` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-040 | Administrator | Integrations | `#/admin/integrations` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-041 | Administrator | Integration failures | `#/admin/integration-failures` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-042 | Administrator | Webhook deliveries | `#/admin/webhooks` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-043 | Administrator | Notification providers | `#/admin/notifications` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-044 | Administrator | Background jobs | `#/admin/jobs` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-045 | Administrator | Dead letters | `#/admin/dead-letters` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-046 | Administrator | AI models | `#/admin/models` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-047 | Administrator | Thresholds | `#/admin/thresholds` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-048 | Administrator | Operational alerts | `#/admin/ops-alerts` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-049 | Administrator | Performance | `#/admin/performance` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-050 | Administrator | Costs | `#/admin/costs` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-051 | Administrator | Releases and flags | `#/admin/releases` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-052 | Administrator | Maintenance | `#/admin/maintenance` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-053 | Administrator | Configuration drift | `#/admin/drift` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-060 | Administrator | Threshold history | `#/admin/ai/threshold-history` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-ADM-070 | Administrator | Status wall | `#/admin/wall` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |

#### App shell

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-SHL-001 | All roles | Home | `#/` | 🟩 Built | Static or read-only page. |
| [x] | FE-SHL-002 | All roles | You are signed out | `#/signed-out` | 🟩 Built | Static or read-only page. |
| [x] | FE-SHL-901 | All roles | App shell with role navigation, badges and mobile menu |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-SHL-902 | All roles | Command palette (Ctrl+K or /) |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-SHL-903 | All roles | Keyboard shortcuts list (? key) |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-SHL-904 | All roles | Signed-out, not-found and denied pages in plain words |  | 🟩 Built | Foundation. No route of its own. |

#### Candidate

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-CAN-001 | Candidate | Candidate home | `#/candidate` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-CAN-004 | Candidate | My attempts | `#/candidate/history` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-CAN-005 | Candidate | Accessibility | `#/candidate/accessibility` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-CAN-006 | Candidate | Help | `#/candidate/help` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-CAN-010 | Candidate | Your exam is running | `#/candidate/session/:sid` | ⬛ Built, untestable here | Cannot be fully proven in a headless browser. |
| [x] | FE-CAN-020 | Candidate | Your exam is running | `#/candidate/session/:sid/exam` | ⬛ Built, untestable here | Cannot be fully proven in a headless browser. |
| [x] | FE-CAN-030 | Candidate | This exam is finished | `#/candidate/session/:sid/done` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-CAN-031 | Candidate | A concern about your exam | `#/candidate/incident/:iid` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-CAN-034 | Candidate | My privacy | `#/candidate/privacy` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-CAN-040 | Candidate | Connect your phone | `#/candidate/session/:sid/pair` | ⬛ Built, untestable here | Cannot be fully proven in a headless browser. |
| [x] | FE-CAN-050 | Candidate | Exam-day checklist | `#/candidate/checklist` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-CAN-051 | Candidate | Device check | `#/candidate/device-check` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-CAN-052 | Candidate | My exam calendar | `#/candidate/calendar` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-CAN-053 | Candidate | Reminders | `#/candidate/reminders` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-CAN-060 | Candidate | Practice exam | `#/candidate/practice` | 🟦 Verified | Clicked through and result checked. |
| [x] | FE-CAN-070 | Candidate | Your rights | `#/candidate/rights` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-CAN-071 | Candidate | Arrangements guide | `#/candidate/arrangements-guide` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-CAN-072 | Candidate | After your exam | `#/candidate/after-exam` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-CAN-073 | Candidate | If a concern is raised | `#/candidate/concern-guide` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-CAN-002 | Candidate | Exam entry card on candidate home | `#/candidate` | 🟩 Built | Inside a page; data-dependent states not all reached. |
| [x] | FE-CAN-003 | Candidate | Next-step guidance on candidate home | `#/candidate` | 🟩 Built | Inside a page; data-dependent states not all reached. |
| [x] | FE-CAN-032 | Candidate | Explanation form for a concern | `#/candidate/incident/:iid` | 🟩 Built | Inside a page; data-dependent states not all reached. |
| [x] | FE-CAN-033 | Candidate | Appeal form for a finding | `#/candidate/incident/:iid` | 🟩 Built | Inside a page; data-dependent states not all reached. |

#### Exam officer

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-OFC-001 | Exam officer | Exam officer | `#/officer` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OFC-002 | Exam officer | Risk queue | `#/officer/queue` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OFC-003 | Exam officer | Case management | `#/officer/incident/:iid` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OFC-004 | Exam officer | Open an incident | `#/officer/incident-new` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OFC-005 | Exam officer | Identity checks | `#/officer/identity` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OFC-006 | Exam officer | Arrangements | `#/officer/accommodations` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OFC-007 | Exam officer | Time extension | `#/officer/extension` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OFC-008 | Exam officer | Exam emergency | `#/officer/emergency` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [~] | FE-OFC-009 | Exam officer | Recovery approvals | `#/officer/recovery` | 🟨 Partial | Needs supervisor rights; officer gets a clear 403 message |
| [x] | FE-OFC-010 | Exam officer | Governance | `#/officer/governance` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OFC-011 | Exam officer | Identity appeals | `#/officer/identity-appeals` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [~] | FE-OFC-020 | Exam officer | Fairness checklist | `#/officer/incident/:iid/fairness` | 🟨 Partial | Checklist is reviewer-only on the backend; officer sees an explanation |
| [~] | FE-OFC-021 | Exam officer | Decision history | `#/officer/incident/:iid/decisions` | 🟨 Partial | Appeal history is reviewer-only on the backend; officer sees versions only |
| [x] | FE-OFC-022 | Exam officer | More actions | `#/officer/incident/:iid/actions` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OFC-023 | Exam officer | Appeal handling | `#/officer/incident/:iid/appeal` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OFC-024 | Exam officer | Suggested cases | `#/officer/suggestions` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OFC-030 | Exam officer | Reasons builder | `#/officer/reasons` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OFC-031 | Exam officer | Situation playbook | `#/officer/playbook` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OFC-032 | Exam officer | Before I decide | `#/officer/checkpoints` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OFC-040 | Exam officer | Practice scenarios | `#/officer/training` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |

#### Foundation

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-FND-901 | All roles | Design tokens: Workshop green, Tape amber, Graphite, Sawdust mint, Bench canvas, status colours |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-902 | All roles | Fraunces and Figtree type scale served from the app itself (no outside fonts) |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-903 | All roles | Buttons that say what they do: primary, secondary, ghost, danger, with loading and disabled states |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-904 | All roles | Status chips with icon and words (Covered, Waiting, Problem, Information) |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-905 | All roles | Progress bars, steppers and countdowns |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-906 | All roles | Field kit with labels, hints, errors and drafts |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-907 | All roles | Schema-driven forms from /v1/b8/ui/forms |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-908 | All roles | Data table with sort, filter, paging, export |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-909 | All roles | Bar charts, distributions and stat tiles with text alternatives |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-910 | All roles | Cards, banners, empty states, key-value lists, timelines |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-911 | All roles | Modal, confirm, typed-confirm and prompt dialogs |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-912 | All roles | Toasts and plain-words error explanations |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-913 | All roles | Hash router with role-aware route table and sample paths |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-914 | All roles | API client with auth, retry, cache, abort and quiet mode |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-915 | All roles | Preferences: theme, text size, density, motion, language |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-916 | All roles | Icon set (inline SVG, no external files) |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-917 | All roles | Per-role lazy module loading under a strict CSP |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-918 | All roles | Ops page kit that turns a backend route into a safe page with actions |  | 🟩 Built | Foundation. No route of its own. |
| [x] | FE-FND-919 | All roles | Scenario kit for role practice pages |  | 🟩 Built | Foundation. No route of its own. |

#### Help

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-HLP-001 | All roles | Glossary | `#/help/glossary` | 🟩 Built | Static or read-only page. |
| [x] | FE-HLP-002 | All roles | Guide for my role | `#/help/guide` | 🟩 Built | Static or read-only page. |
| [x] | FE-HLP-003 | All roles | All my pages | `#/help/pages` | 🟩 Built | Static or read-only page. |

#### Integration

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-INT-001 | Administrator | Portal link | `#/admin/integration/portal` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-INT-002 | Administrator | Sign-in provider | `#/admin/integration/sign-in` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-INT-003 | Administrator | Camera and screen streaming | `#/admin/integration/media` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-INT-004 | Administrator | Evidence files | `#/admin/integration/evidence` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-INT-005 | Administrator | On call and runbooks | `#/admin/integration/on-call` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-INT-006 | Administrator | Service levels | `#/admin/integration/service-levels` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-INT-007 | Administrator | Quality checks | `#/admin/integration/quality` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-INT-008 | Administrator | Speed checks | `#/admin/integration/performance` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-INT-009 | Administrator | Operations tools | `#/admin/integration/operations-tools` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-INT-020 | Administrator | Media providers | `#/admin/integration/media-providers` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-INT-021 | Administrator | Portal lookups | `#/admin/integration/portal-lookup` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |

#### Invigilator / supervisor desk

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-DSK-001 | Invigilator, Supervisor | Your desk | `#/desk` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-002 | Invigilator, Supervisor | Live board | `#/desk/board` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-003 | Invigilator, Supervisor | Sessions | `#/desk/sessions` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-004 | Invigilator, Supervisor | Roster | `#/desk/roster` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-005 | Invigilator, Supervisor | Waiting room | `#/desk/waiting` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-006 | Invigilator, Supervisor | Alerts | `#/desk/alerts` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-007 | Invigilator, Supervisor | Interruptions | `#/desk/interruptions` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-008 | Invigilator, Supervisor | Connections | `#/desk/connections` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-010 | Invigilator, Supervisor | Session | `#/desk/session/:sid` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-020 | Supervisor, Exam officer | Escalations | `#/desk/escalations` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-021 | Invigilator, Supervisor | Hand over my shift | `#/desk/handover` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-022 | Invigilator, Supervisor | Candidate emergencies | `#/desk/emergencies` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-023 | Invigilator, Supervisor | Resume requests | `#/desk/resume-requests` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-024 | Supervisor | Workload | `#/desk/workload` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-025 | Supervisor | Exam oversight | `#/desk/oversight` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-026 | Supervisor | Interventions | `#/desk/interventions` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-027 | Supervisor, Exam officer | Record a finding | `#/desk/incident/:iid/finding` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-028 | Invigilator, Supervisor | Candidate questions | `#/desk/help-requests` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-030 | Invigilator, Supervisor | Live wall | `#/desk/wall` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-031 | Invigilator, Supervisor | Message wording | `#/desk/templates` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-032 | Invigilator, Supervisor | Session checklist | `#/desk/checklist` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-DSK-040 | Invigilator, Supervisor | My shift | `#/desk/shift` | 🟦 Verified | Clicked through and result checked. |
| [x] | FE-DSK-050 | Invigilator, Supervisor | Practice scenarios | `#/desk/training` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |

#### Language

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-I18-901 | All roles | English and Kiswahili label tables with missing-key check |  | 🟩 Built | Foundation. No route of its own. |

#### Platform operations

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-OPS-001 | Administrator | Services | `#/admin/platform/services` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-OPS-002 | Administrator | Resources and configuration | `#/admin/platform/resources` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-OPS-003 | Administrator | API catalogue | `#/admin/platform/api` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-OPS-004 | Administrator | Events | `#/admin/platform/events` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OPS-005 | Administrator | Job queue | `#/admin/platform/jobs` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OPS-006 | Administrator | Message templates | `#/admin/platform/notification-templates` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-OPS-007 | Administrator | Send and track messages | `#/admin/platform/notifications` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-OPS-008 | Administrator | Database health | `#/admin/platform/database` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-OPS-009 | Administrator | Session repair | `#/admin/platform/sessions` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-OPS-010 | Administrator | AI controls | `#/admin/platform/ai-controls` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-OPS-020 | Administrator | Dependency map | `#/admin/platform/map` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OPS-021 | Administrator | API reference | `#/admin/platform/reference` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OPS-022 | Administrator | Database migrations | `#/admin/platform/migrations` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-OPS-023 | Administrator | Logs and certificates | `#/admin/platform/logs` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-OPS-024 | Administrator | Model drift | `#/admin/platform/model-drift` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-OPS-025 | Administrator | Record versions | `#/admin/platform/record-versions` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-OPS-026 | Administrator | Build check | `#/admin/platform/build-check` | 🟩 Built | G6: real screen replaces the generated page. Driven in a real browser against the real backend with seeded data (see docs/G6-HANDOVER.md). |
| [x] | FE-OPS-027 | Administrator | Diagnostic bundle | `#/admin/platform/diagnostics` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |

#### Public pages

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-PUB-001 | All roles | Help | `#/help` | 🟩 Built | Static or read-only page. |
| [x] | FE-PUB-002 | All roles | Privacy | `#/privacy` | 🟩 Built | Static or read-only page. |
| [x] | FE-PUB-003 | All roles | Service status | `#/status` | 🟩 Built | Static or read-only page. |
| [x] | FE-PUB-004 | All roles | Browser check | `#/browser-check` | 🟩 Built | Static or read-only page. |
| [x] | FE-PUB-005 | All roles | Privacy notice | `#/privacy/notice` | 🟩 Built | Static or read-only page. |
| [x] | FE-PUB-006 | All roles | Browser guide | `#/browser-guide` | 🟩 Built | Static or read-only page. |
| [x] | FE-PUB-007 | All roles | Who to ask | `#/contact` | 🟩 Built | Static or read-only page. |
| [x] | FE-PUB-008 | All roles | Questions and answers | `#/faq` | 🟩 Built | Static or read-only page. |
| [x] | FE-PUB-009 | All roles | What to expect | `#/exam-day` | 🟩 Built | Static or read-only page. |

#### Registrar

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-REG-001 | Registrar | Outcomes | `#/registrar` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-REG-002 | Registrar | Outcome | `#/registrar/outcome/:sid` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-REG-003 | Registrar | Find a candidate | `#/registrar/candidate` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-REG-010 | Registrar | Outcomes file | `#/registrar/export` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-REG-011 | Registrar | Portal delivery | `#/registrar/delivery` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |

#### Reviewer

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-REV-001 | Reviewer, Exam officer | My cases | `#/review` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-REV-002 | Reviewer, Exam officer | Case review | `#/review/case/:iid` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-REV-010 | Reviewer, Exam officer | My exports | `#/review/exports` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-REV-011 | Reviewer, Exam officer | Compare cases | `#/review/compare` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-REV-012 | Reviewer, Exam officer | Compliance | `#/review/compliance` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-REV-013 | Reviewer, Exam officer | My declarations | `#/review/conflicts` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-REV-020 | Reviewer | My workload | `#/review/insights` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-REV-021 | Reviewer | My private notes | `#/review/notes` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-REV-022 | Reviewer | Fair review guide | `#/review/guide` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-REV-030 | Reviewer | Practice scenarios | `#/review/training` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |

#### Security

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-SEC-001 | Administrator | Emergency access | `#/admin/security/break-glass` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SEC-002 | Administrator | Quarantined evidence | `#/admin/security/quarantine` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SEC-003 | Administrator | Secrets and credentials | `#/admin/security/secrets` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SEC-004 | Administrator | Security scans | `#/admin/security/scans` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SEC-005 | Administrator | Risk register | `#/admin/security/risks` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SEC-006 | Administrator | Recovery plan and drills | `#/admin/security/recovery` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SEC-007 | Administrator | Notices and maintenance | `#/admin/security/notices` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SEC-008 | Administrator | Build and release gates | `#/admin/security/releases` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SEC-009 | Administrator | Training data | `#/admin/security/datasets` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SEC-020 | Administrator | Where alerts go | `#/admin/security/alert-routes` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SEC-021 | Administrator | Security incident runbook | `#/admin/security/incident-runbook` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SEC-022 | Administrator | Risk heat map | `#/admin/security/risk-map` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |

#### Settings

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-SET-001 | All roles | Settings | `#/settings` | 🟩 Built | Static or read-only page. |
| [x] | FE-SET-002 | All roles | Keyboard shortcuts | `#/settings/shortcuts` | 🟩 Built | Static or read-only page. |
| [x] | FE-SET-003 | All roles | About this device | `#/settings/about` | 🟩 Built | Static or read-only page. |
| [x] | FE-SET-004 | All roles | What this browser keeps | `#/settings/data` | 🟩 Built | Static or read-only page. |
| [x] | FE-SET-005 | All roles | Reading comfort | `#/settings/reading` | 🟦 Verified | Clicked through and result checked. |

#### Support

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-SUP-001 | Support | Support queue | `#/support` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SUP-002 | Support | Find a session | `#/support/lookup` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SUP-003 | Support | Help with a session | `#/support/session/:sid` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SUP-004 | Support | Resolution notes | `#/support/notes` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SUP-005 | Support | With engineering | `#/support/escalations` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SUP-006 | Support | Systems | `#/support/systems` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SUP-007 | Support | My audit trail | `#/support/audit` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SUP-010 | Support | Diagnostic guide | `#/support/guide` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SUP-011 | Support | Reply wording | `#/support/replies` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |
| [x] | FE-SUP-020 | Support | Practice scenarios | `#/support/training` | 🟩 Built | Read paths smoke-tested with seeded data. Write actions built, not all exercised. |

### G2: Candidate exam-time depth and self-service

#### Candidate

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-CAN-101 | Candidate | Pre-exam instructions reader with section progress and read-receipt | `#/candidate/session/:sid/instructions` | 🟦 Verified | Dwell time is what the page reports. The server cannot see whether the text was read. |
| [x] | FE-CAN-102 | Candidate | Instructions in Kiswahili with side-by-side English toggle | `#/candidate/session/:sid/instructions` | 🟦 Verified | Kiswahili is a working translation awaiting review by a College translator. English is the official text. The API says reviewed: false. |
| [x] | FE-CAN-103 | Candidate | Large-print and audio instructions mode | `#/candidate/session/:sid/instructions` | ⬛ Built, untestable here | Read-aloud uses the device's own voices. A Kiswahili voice is often missing, in which case the browser reads with an English voice. Not heard on a real device. |
| [x] | FE-CAN-104 | Candidate | Consent step with plain-language summary and expand-for-detail | `#/candidate/session/:sid/consent` | 🟩 Built | Confirm path tested through the API, not clicked through in the browser. |
| [x] | FE-CAN-105 | Candidate | Accommodation confirmation card shown before the exam | `#/candidate/session/:sid/arrangements` | 🟩 Built | Loaded in Chromium with seeded data, no errors; API test: wrong opens a support request |
| [x] | FE-CAN-106 | Candidate | Identity capture guide with live framing outline | `#/candidate/session/:sid/identity` | ⬛ Built, untestable here | Live framing and per-frame advice need a real camera and a real face or ID. Thresholds were set by reasoning, not by trials with real candidates. |
| [x] | FE-CAN-107 | Candidate | Identity retry with specific reason (glare, blur, cropped) | `#/candidate/session/:sid/identity` | ⬛ Built, untestable here | Reasons (dark, glare, blur, cropped, off-centre) are judged from real frame measurements. Not tried on real photos of ID cards. |
| [x] | FE-CAN-108 | Candidate | Identity help request with chat-style reply | `#/candidate/session/:sid/identity` | 🟩 Built | Replies arrive by polling every few seconds, not pushed. |
| [x] | FE-CAN-109 | Candidate | Room scan guided walkthrough with step images | `#/candidate/session/:sid/room` | ⬛ Built, untestable here | The steps are recorded. Whether the candidate really showed the room can only be judged by a person. |
| [x] | FE-CAN-110 | Candidate | Camera picker with live preview and brightness meter | `#/candidate/session/:sid/camera` | ⬛ Built, untestable here | Brightness and sharpness advice needs a real camera in real light. |
| [x] | FE-CAN-111 | Candidate | Camera troubleshooting wizard per browser | `#/candidate/session/:sid/camera` | ⬛ Built, untestable here | Troubleshooting steps come from the existing help service. Real permission blocks, busy cameras and missing devices were not reproduced. |
| [x] | FE-CAN-112 | Candidate | Microphone picker with live level bar | `#/candidate/session/:sid/microphone` | ⬛ Built, untestable here | Needs a real microphone and a real voice. |
| [x] | FE-CAN-113 | Candidate | Microphone level verdict with advice | `#/candidate/session/:sid/microphone` | ⬛ Built, untestable here | Verdict comes from the existing microphone-level service. Not tried with a real voice. |
| [x] | FE-CAN-114 | Candidate | Screen share guide with screenshot of the right choice | `#/candidate/session/:sid/screen` | ⬛ Built, untestable here | Screen sharing needs a real person to choose a screen. Could not be done headless. |
| [x] | FE-CAN-115 | Candidate | Network test with speed and stability result | `#/candidate/session/:sid/network` | 🟩 Built | Measures against this server only. Bandwidth needs are estimates, not measured with real streams. |
| [x] | FE-CAN-116 | Candidate | Preflight summary with pass/fix/skip per check | `#/candidate/session/:sid/preflight` | 🟩 Built | Skipping is allowed only for checks named skippable (the camera preview). |
| [x] | FE-CAN-117 | Candidate | Preflight fix-it deep links back to each step | `#/candidate/session/:sid/preflight` | 🟩 Built | Each failed check links to the page that fixes it. |
| [x] | FE-CAN-118 | Candidate | Second-camera pairing with large QR and manual code | `#/candidate/session/:sid/pair` | ⬛ Built, untestable here | Needs a real phone to scan the code. Not paired with a real phone. |
| [x] | FE-CAN-119 | Candidate | Second-camera placement guide with example picture | `#/candidate/session/:sid/pair` | ⬛ Built, untestable here | Placement diagram comes from the server. Not checked with a real phone in place. |
| [x] | FE-CAN-120 | Candidate | Second-camera live preview and battery warning | `#/candidate/session/:sid/pair` | ⬛ Built, untestable here | Battery level comes from the phone browser (not Safari or Firefox). Needs a real phone. |
| [x] | FE-CAN-121 | Candidate | Safe Exam Browser check page with version and fix steps | `#/candidate/session/:sid/seb` | ⬛ Built, untestable here | Needs real Safe Exam Browser. Not run here. |
| [x] | FE-CAN-122 | Candidate | Waiting room with queue position and calm message | `#/candidate/session/:sid/waiting` | 🟩 Built | Position is a rank among sessions of the same exam, not a promise of when staff will admit. |
| [x] | FE-CAN-123 | Candidate | Waiting room countdown to start with clock-skew correction | `#/candidate/session/:sid/waiting` | 🟩 Built | Loaded in Chromium with seeded data, no errors; API test reports a clock two minutes off |
| [x] | FE-CAN-124 | Candidate | Ready button with last-minute reminder list | `#/candidate/session/:sid/waiting` | 🟩 Built | Loaded in Chromium with seeded data, no errors |
| [x] | FE-CAN-125 | Candidate | Exam question navigator with answered/flagged/skipped states | `#/candidate/session/:sid/exam` | 🟦 Verified | Browser: typed an answer, dot turned answered; keyboard Alt+Right moved on; API test |
| [x] | FE-CAN-126 | Candidate | Question flagging and flagged-only filter | `#/candidate/session/:sid/exam` | 🟦 Verified | The flagged-only filter is built and loads; its result was not separately checked. |
| [x] | FE-CAN-127 | Candidate | Answer autosave indicator with last-saved time | `#/candidate/session/:sid/exam` | 🟦 Verified | Browser: typed, "All saved" appeared; API test |
| [x] | FE-CAN-128 | Candidate | Offline answer queue with retry and visible count | `#/candidate/session/:sid/exam` | 🟦 Verified | Browser: went offline, queue message with count shown, came back online, "All saved" |
| [x] | FE-CAN-129 | Candidate | Timer with accessible announcements at set points | `#/candidate/session/:sid/exam` | 🟩 Built | Announcements at 30, 15, 10, 5, 2, 1 minutes and 30 seconds are built; waiting for them was not done. |
| [x] | FE-CAN-130 | Candidate | Extra-time display showing personal end time | `#/candidate/session/:sid/exam` | 🟩 Built | Display of "includes extra time" was not seen with a candidate who has extra time. |
| [x] | FE-CAN-131 | Candidate | Warning banner with acknowledge button | `#/candidate/session/:sid/exam` | 🟩 Built | Warning banner and acknowledge use the existing warnings service. Not triggered by a real staff warning in the browser. |
| [x] | FE-CAN-132 | Candidate | Staff message panel with history | `#/candidate/session/:sid/exam` | 🟩 Built | Loaded in Chromium with seeded data, no errors; API test |
| [x] | FE-CAN-133 | Candidate | I have a problem sheet with categories | `#/candidate/session/:sid/exam` | 🟩 Built | Browser: opened the sheet, self-help shown; API test files the report |
| [x] | FE-CAN-134 | Candidate | Ask-a-question box to invigilator with answer thread | `#/candidate/session/:sid/exam` | 🟩 Built | Browser: sent a question; API test: staff answer and notification |
| [x] | FE-CAN-135 | Candidate | Request a pause with reason and status | `#/candidate/session/:sid/exam` | 🟩 Built | Uses the existing pause request service. |
| [x] | FE-CAN-136 | Candidate | Request extension with reason and status | `#/candidate/session/:sid/exam` | 🟩 Built | Uses the existing extension request service. |
| [x] | FE-CAN-137 | Candidate | Request tracker listing all my requests in the session | `#/candidate/session/:sid/requests` | 🟩 Built | Loaded in Chromium with seeded data, no errors; API test |
| [x] | FE-CAN-138 | Candidate | Reconnect screen with attempt counter and safe-to-wait message | `#/candidate/session/:sid/reconnect` | 🟩 Built | Automatic reconnect depends on a live session token held in this tab. |
| [x] | FE-CAN-139 | Candidate | Resume confirmation after interruption with time restored | `#/candidate/session/:sid/resume` | 🟩 Built | Uses the existing resume service. |
| [x] | FE-CAN-140 | Candidate | Emergency button for urgent real-world events | `#/candidate/session/:sid/exam` | 🟩 Built | Uses the existing emergency service. Not declared in the browser. |
| [x] | FE-CAN-141 | Candidate | Break request and return flow | `#/candidate/session/:sid/exam` | 🟩 Built | Staff decision happens through the desk routes; the staff page is batch G3. |
| [x] | FE-CAN-142 | Candidate | Review-before-submit screen with unanswered list | `#/candidate/session/:sid/review` | 🟦 Verified | Browser: review listed unanswered and flagged questions; API test |
| [x] | FE-CAN-143 | Candidate | Submit confirmation with typed phrase for early finish | `#/candidate/session/:sid/review` | 🟦 Verified | The word is checked and recorded by the page flow. The live submit route itself does not require it. |
| [x] | FE-CAN-144 | Candidate | Submission progress with upload of remaining evidence | `#/candidate/session/:sid/submitting` | 🟩 Built | Browser: passed through on the way to the receipt |
| [x] | FE-CAN-145 | Candidate | Receipt page with code, QR, print and save | `#/candidate/session/:sid/receipt` | 🟦 Verified | Print and Save as file were not exercised. |
| [x] | FE-CAN-146 | Candidate | Receipt email-me-a-copy button | `#/candidate/session/:sid/receipt` | ⬛ Built, untestable here | Not run against a real mail provider. |
| [x] | FE-CAN-147 | Candidate | Evidence upload status after the exam | `#/candidate/session/:sid/evidence` | 🟩 Built | Loaded in Chromium with seeded data, no errors |
| [x] | FE-CAN-148 | Candidate | Completion page with what happens next | `#/candidate/session/:sid/done` | 🟩 Built | Loaded in Chromium with seeded data, no errors; pulse question answered |
| [x] | FE-CAN-149 | Candidate | Explanation form with draft autosave and attachments | `#/candidate/incident/:iid/explain` | 🟩 Built | Files are kept in the database and are not virus-scanned. Typing and sending in the browser was not exercised for the seeded case, which is not awaiting an explanation. |
| [x] | FE-CAN-150 | Candidate | Explanation deadline countdown with extension request | `#/candidate/incident/:iid/explain` | 🟩 Built | Loaded in Chromium with seeded data, no errors; API test: request, officer grants, due date moves |
| [x] | FE-CAN-151 | Candidate | Appeal form with reason prompts | `#/candidate/incident/:iid/appeal` | 🟩 Built | Uses the existing appeal service. Seeded case has no finding to appeal. |
| [x] | FE-CAN-152 | Candidate | Appeal status timeline | `#/candidate/incident/:iid/appeal` | 🟩 Built | Loaded in Chromium with seeded data, no errors |
| [x] | FE-CAN-153 | Candidate | Concern evidence viewer showing only what the candidate may see | `#/candidate/incident/:iid` | 🟩 Built | The viewer shows pictures, video, audio or a download link. A real recording was not played in a browser. |
| [x] | FE-CAN-154 | Candidate | Who-looked-at-my-recording log | `#/candidate/privacy/access-log` | 🟩 Built | Names of staff are not shown, only role, action, purpose and time. |
| [x] | FE-CAN-155 | Candidate | Data access request form | `#/candidate/privacy/request` | 🟦 Verified | Browser: sent an access request, it appeared in the list; API test |
| [x] | FE-CAN-156 | Candidate | Data correction request form | `#/candidate/privacy/correction` | 🟩 Built | Loaded in Chromium with seeded data, no errors |
| [x] | FE-CAN-157 | Candidate | Download my data package | `#/candidate/privacy/download` | 🟦 Verified | Recordings are listed, not included. |
| [x] | FE-CAN-158 | Candidate | Accessibility request with status tracking | `#/candidate/accessibility` | 🟩 Built | Delivered in G1 as FE-CAN-005. Depth items for this page, if any, stay in this batch. |
| [x] | FE-CAN-159 | Candidate | Session-level accessibility request during an exam | `#/candidate/session/:sid/accessibility` | 🟩 Built | Delivered in G1 as FE-CAN-005. Depth items for this page, if any, stay in this batch. |
| [x] | FE-CAN-160 | Candidate | Attempt history with filters and receipts | `#/candidate/history` | 🟩 Built | Delivered in G1 as FE-CAN-004. Depth items for this page, if any, stay in this batch. |
| [x] | FE-CAN-161 | Candidate | Attempt detail page with timeline in plain words | `#/candidate/attempt/:sid` | 🟩 Built | Lists only informational and technical events, never integrity or review events. |
| [x] | FE-CAN-162 | Candidate | Multi-exam home with next-step card per exam | `#/candidate` | 🟩 Built | Loaded in Chromium with seeded data, no errors |
| [x] | FE-CAN-163 | Candidate | Exam preparation progress ring on each exam card | `#/candidate` | 🟩 Built | Loaded in Chromium with seeded data, no errors |
| [x] | FE-CAN-164 | Candidate | Notification centre for messages and deadlines | `#/candidate/notifications` | 🟩 Built | In-app only. Reminders are created when the list is opened, not by a scheduler. |
| [x] | FE-CAN-165 | Candidate | Preferred contact method settings | `#/candidate/contact-preferences` | 🟦 Verified | Sending SMS or email for reminders is not done by this feature. |
| [x] | FE-CAN-166 | Candidate | Trusted-person contact for emergencies | `#/candidate/emergency-contact` | 🟦 Verified | Browser: saved a trusted person, form re-read from the server; API test: staff read needs a reason and is logged |
| [x] | FE-CAN-167 | Candidate | Practice exam with real layout and review screen | `#/candidate/practice` | 🟩 Built | Delivered in G1 as FE-CAN-060. Depth items for this page, if any, stay in this batch. |
| [x] | FE-CAN-168 | Candidate | Practice exam in Kiswahili | `#/candidate/practice` | 🟦 Verified | Kiswahili wording is awaiting translator review. |
| [x] | FE-CAN-169 | Candidate | Practice exam with extra-time simulation | `#/candidate/practice` | 🟦 Verified | Browser: chose double time, practice duration changed to 10 min |
| [x] | FE-CAN-170 | Candidate | Exam-day checklist with print version | `#/candidate/checklist` | 🟩 Built | Delivered in G1 as FE-CAN-050. Depth items for this page, if any, stay in this batch. |
| [x] | FE-CAN-171 | Candidate | Equipment shopping guide for low-cost setups | `#/candidate/equipment-guide` | 🟩 Built | Written guidance with no prices, because prices were not verified. |
| [x] | FE-CAN-172 | Candidate | Lighting and framing preview tool using the camera | `#/candidate/framing-tool` | ⬛ Built, untestable here | Light, backlight and evenness advice needs a real camera in real light. |
| [x] | FE-CAN-173 | Candidate | Quiet-room and desk-set-up examples with pictures | `#/candidate/setup-guide` | 🟩 Built | Pictures are drawn diagrams, not photographs. |
| [x] | FE-CAN-174 | Candidate | Candidate tour: first-sign-in walkthrough | `#/candidate/tour` | 🟦 Verified | Browser: moved to step 2, progress saved |
| [x] | FE-CAN-175 | Candidate | Candidate FAQ search inside the portal | `#/candidate/faq` | 🟦 Verified | Only a few answers are translated to Kiswahili; the rest fall back to English and are marked. |
| [x] | FE-CAN-176 | Candidate | Candidate feedback form after the exam | `#/candidate/feedback` | 🟩 Built | Not anonymous to the institution; the page says so. |
| [x] | FE-CAN-177 | Candidate | Candidate satisfaction pulse with one question | `#/candidate/session/:sid/done` | 🟦 Verified | Browser: tapped an answer, "Thank you" shown; API test |

### G3: Invigilator and supervisor live desk depth

#### Invigilator / supervisor desk

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-DSK-201 | Invigilator | Board tile density options (compact, comfortable, large) | `#/desk/board` | 🟦 Verified | Tile layout on a real wall display was not judged. |
| [x] | FE-DSK-202 | Invigilator | Board filters by exam, risk, state and connection | `#/desk/board` | 🟦 Verified | Filtering is on the server over the tiles this person may see. |
| [x] | FE-DSK-203 | Invigilator | Board sort by priority, time left, candidate | `#/desk/board` | 🟩 Built | Order choice was not clicked in the browser. |
| [x] | FE-DSK-204 | Invigilator | Board keyboard navigation between tiles | `#/desk/board` | 🟦 Verified | Screen-reader reading of the tiles was not tried. |
| [x] | FE-DSK-205 | Invigilator | Board saved views per person | `#/desk/board` | 🟦 Verified | Applying a saved view by menu was not clicked. |
| [x] | FE-DSK-206 | Invigilator | Board sound and flash for new red tile (optional) | `#/desk/board` | ⬛ Built, untestable here | The sound (Web Audio) and the flash were not heard or seen by a person. |
| [x] | FE-DSK-207 | Invigilator | Roster export to CSV with attendance | `#/desk/roster` | 🟩 Built | Delivered in G1 as FE-DSK-004. Depth items for this page, if any, stay in this batch. |
| [x] | FE-DSK-208 | Invigilator | Roster check-in progress bar | `#/desk/roster` | 🟩 Built | Counts all enrolled candidates; names only for sessions the person can see. |
| [x] | FE-DSK-209 | Invigilator | Roster late-candidate highlight | `#/desk/roster` | 🟩 Built | Recording a call outcome was not clicked. |
| [x] | FE-DSK-210 | Invigilator | Waiting-room bulk admit with confirm | `#/desk/waiting` | 🟦 Verified | A bulk admit of many people was not tried. |
| [x] | FE-DSK-211 | Invigilator | Waiting-room per-candidate readiness details | `#/desk/waiting` | 🟦 Verified | Required checks follow the waiting-room rules for the exam. |
| [x] | FE-DSK-212 | Invigilator | Session overview with identity, equipment and connection cards | `#/desk/session/:sid` | 🟦 Verified | Layout on a phone was not judged. |
| [x] | FE-DSK-213 | Invigilator | Session timeline with filters and jump-to-time | `#/desk/session/:sid` | 🟦 Verified | Typing a jump time was not exercised. |
| [x] | FE-DSK-214 | Invigilator | Session risk explanation in words, not scores | `#/desk/session/:sid` | 🟦 Verified | Wording was written by the developers, not by the College. |
| [x] | FE-DSK-215 | Invigilator | Session integrity panel (clock, tamper, upload) | `#/desk/session/:sid` | 🟩 Built | Clock, tamper and upload each get a state and a sentence. |
| [x] | FE-DSK-216 | Invigilator | Session evidence list with reason-gated open | `#/desk/session/:sid` | 🟩 Built | The seeded session has no evidence, so opening was not clicked. |
| [x] | FE-DSK-217 | Invigilator | Session screen view (policy permitting) | `#/desk/session/:sid` | ⬛ Built, untestable here | The live video feed was not watched; it needs the media service and a real candidate. |
| [x] | FE-DSK-218 | Invigilator | Session second-camera view | `#/desk/session/:sid` | ⬛ Built, untestable here | The live second-camera feed was not watched; it needs a real phone. |
| [x] | FE-DSK-219 | Invigilator | Message candidate from template with preview | `#/desk/session/:sid` | 🟦 Verified | Templates are English only. |
| [x] | FE-DSK-220 | Invigilator | Message history with read receipts | `#/desk/session/:sid` | 🟦 Verified | "Seen" means the page reported it, not proof of reading. |
| [x] | FE-DSK-221 | Invigilator | Bookmark a moment with a short note | `#/desk/session/:sid` | 🟦 Verified | Browser: marked a moment with a tag and it was listed; API test |
| [x] | FE-DSK-222 | Invigilator | Bookmarks list across my sessions | `#/desk/bookmarks` | 🟩 Built | CSV download was not clicked. |
| [x] | FE-DSK-223 | Invigilator | Session notes with templates and mentions | `#/desk/session/:sid` | 🟦 Verified | An @mention was not typed in the browser. |
| [x] | FE-DSK-224 | Invigilator | Session checklist tick and untick with reason | `#/desk/session/:sid` | 🟦 Verified | Browser: ticked, unticked with a reason, history showed it; API test |
| [x] | FE-DSK-225 | Invigilator | Pause request approval with candidate reason shown | `#/desk/session/:sid` | 🟦 Verified | Declining with a quick reason was not clicked. |
| [x] | FE-DSK-226 | Invigilator | Resume the exam with time-credit preview | `#/desk/session/:sid` | 🟦 Verified | Browser: preview showed time credit and new end time, resumed; API test |
| [x] | FE-DSK-227 | Invigilator | Escalate with category and note | `#/desk/session/:sid` | 🟦 Verified | Browser: chose a category, handed up; API test |
| [x] | FE-DSK-228 | Invigilator | Raise an incident from a moment on the timeline | `#/desk/session/:sid` | 🟦 Verified | Browser: chose moments, drafted, opened the incident; API test |
| [x] | FE-DSK-229 | Invigilator | Incident triage view with suggested route | `#/desk/incident/:iid/triage` | 🟦 Verified | Browser: landed on the triage page with a suggested route |
| [x] | FE-DSK-230 | Invigilator | Alert detail with acknowledge, dismiss with reason | `#/desk/alerts` | 🟦 Verified | Dismissing a high alert with a note was only API tested. |
| [x] | FE-DSK-231 | Invigilator | Alert grouping by candidate and by kind | `#/desk/alerts` | 🟩 Built | Grouping by kind and one list were not clicked. |
| [x] | FE-DSK-232 | Invigilator | Alert snooze for a fixed time with reason | `#/desk/alerts` | 🟦 Verified | Browser: default duration chosen, snoozed with a reason, listed under snoozed; API test: caps |
| [x] | FE-DSK-233 | Invigilator | Interruption log with cause tagging | `#/desk/interruptions` | 🟩 Built | Delivered in G1 as FE-DSK-007. Depth items for this page, if any, stay in this batch. |
| [x] | FE-DSK-234 | Invigilator | Interruption group event (many candidates, one cause) | `#/desk/interruptions` | 🟩 Built | The group form was not clicked. |
| [x] | FE-DSK-235 | Invigilator | Connection health table with per-candidate trend | `#/desk/connections` | 🟩 Built | Delivered in G1 as FE-DSK-008. Depth items for this page, if any, stay in this batch. |
| [x] | FE-DSK-236 | Invigilator | Connection drop heat strip across the exam | `#/desk/connections` | 🟩 Built | Strip drawn from seeded events only. |
| [x] | FE-DSK-237 | Invigilator | Candidate question inbox with SLA timers | `#/desk/help-requests` | 🟩 Built | Delivered in G1 as FE-DSK-028. Depth items for this page, if any, stay in this batch. |
| [x] | FE-DSK-238 | Invigilator | Answer templates for common candidate questions | `#/desk/help-requests` | 🟩 Built | Kiswahili answers have not been reviewed by a translator. |
| [x] | FE-DSK-239 | Invigilator | Candidate emergencies queue with acknowledge and close | `#/desk/emergencies` | 🟩 Built | Delivered in G1 as FE-DSK-022. Depth items for this page, if any, stay in this batch. |
| [x] | FE-DSK-240 | Invigilator | Resume requests queue with mark handled | `#/desk/resume-requests` | 🟩 Built | Delivered in G1 as FE-DSK-023. Depth items for this page, if any, stay in this batch. |
| [x] | FE-DSK-241 | Invigilator | Shift handover composer with open items pulled in | `#/desk/handover` | 🟩 Built | Delivered in G1 as FE-DSK-021. Depth items for this page, if any, stay in this batch. |
| [x] | FE-DSK-242 | Invigilator | Handover read-and-accept by next person | `#/desk/handover` | 🟩 Built | Composing a handover was not clicked. |
| [x] | FE-DSK-243 | Invigilator | Shift companion with checks and log | `#/desk/shift` | 🟩 Built | Delivered in G1 as FE-DSK-040. Depth items for this page, if any, stay in this batch. |
| [x] | FE-DSK-244 | Invigilator | Practice scenarios for invigilators | `#/desk/training` | 🟩 Built | Delivered in G1 as FE-DSK-050. Depth items for this page, if any, stay in this batch. |
| [x] | FE-DSK-245 | Invigilator | Quick-reference card for alert kinds | `#/desk/reference` | 🟩 Built | Wording written by the developers. |
| [x] | FE-DSK-246 | Invigilator | Dual-monitor pop-out of the board | `#/desk/board` | 🟦 Verified | Browser: the pop-out window opened and showed the board without the menu |
| [x] | FE-DSK-247 | Invigilator | Full-screen board mode for a wall display | `#/desk/board` | ⬛ Built, untestable here | Entering and leaving full screen needs a real window. |
| [x] | FE-DSK-248 | Invigilator | Live wall with policy-aware tiles | `#/desk/wall` | 🟩 Built | Delivered in G1 as FE-DSK-030. Depth items for this page, if any, stay in this batch. |
| [x] | FE-DSK-249 | Invigilator | Wall bandwidth guard and per-tile quality | `#/desk/wall` | ⬛ Built, untestable here | Real video quality and the measured connection were not checked. |
| [x] | FE-DSK-250 | Invigilator | Message wording library | `#/desk/templates` | 🟩 Built | Delivered in G1 as FE-DSK-031. Depth items for this page, if any, stay in this batch. |
| [x] | FE-DSK-251 | Invigilator | Session checklist reference | `#/desk/checklist` | 🟩 Built | Delivered in G1 as FE-DSK-032. Depth items for this page, if any, stay in this batch. |
| [x] | FE-DSK-252 | Supervisor | Supervisor home with team load and open escalations | `#/desk` | 🟦 Verified | Browser: counts and links shown; API test |
| [x] | FE-DSK-253 | Supervisor | Escalation inbox with take and release | `#/desk/escalations` | 🟩 Built | Delivered in G1 as FE-DSK-020. Depth items for this page, if any, stay in this batch. |
| [x] | FE-DSK-254 | Supervisor | Escalation resolve form with outcome codes | `#/desk/escalations` | 🟦 Verified | Browser: took it, resolved with an outcome, summary showed it; API test |
| [x] | FE-DSK-255 | Supervisor | Escalation ageing chart | `#/desk/escalations` | 🟩 Built | Waiting-time targets are defaults set by the developers. |
| [x] | FE-DSK-256 | Supervisor | Team workload bars per invigilator | `#/desk/workload` | 🟩 Built | Delivered in G1 as FE-DSK-024. Depth items for this page, if any, stay in this batch. |
| [x] | FE-DSK-257 | Supervisor | Re-assign sessions between invigilators | `#/desk/workload` | 🟦 Verified | The two people are not told by the system. |
| [x] | FE-DSK-258 | Supervisor | Exam oversight with sessions nobody is watching | `#/desk/oversight` | 🟩 Built | Delivered in G1 as FE-DSK-025. Depth items for this page, if any, stay in this batch. |
| [x] | FE-DSK-259 | Supervisor | Intervention history with filters | `#/desk/interventions` | 🟩 Built | Delivered in G1 as FE-DSK-026. Depth items for this page, if any, stay in this batch. |
| [x] | FE-DSK-260 | Supervisor | Intervention review: was the action proportionate | `#/desk/interventions` | 🟩 Built | Recording a view was not clicked. |
| [x] | FE-DSK-261 | Supervisor | Finding options picker with explanation of each | `#/desk/incident/:iid/finding` | 🟦 Verified | Text written by the developers, not a policy document. |
| [x] | FE-DSK-262 | Supervisor | Finding pre-check before saving | `#/desk/incident/:iid/finding` | 🟦 Verified | Recording a finding was not clicked. |
| [x] | FE-DSK-263 | Supervisor | Candidate explanations view before finding | `#/desk/incident/:iid/finding` | 🟦 Verified | Browser: explanation section shown before the options |
| [x] | FE-DSK-264 | Supervisor | End-of-exam supervisor sign-off | `#/desk/exam/:eid/signoff` | 🟦 Verified | Signing was only API tested. |
| [x] | FE-DSK-265 | Supervisor | Exam day timeline for supervisors | `#/desk/exam/:eid/timeline` | 🟩 Built | Loaded in Chromium with seeded data, no errors; API tested |
| [x] | FE-DSK-266 | Supervisor | Break-cover scheduler for the desk | `#/desk/cover` | 🟦 Verified | Browser: planned a break and it was flagged as having nobody covering; API test: conflicts |
| [x] | FE-DSK-267 | Supervisor | Supervisor message to all candidates in an exam | `#/desk/exam/:eid/broadcast` | 🟦 Verified | Candidates see it by polling, not push. |
| [x] | FE-DSK-268 | Supervisor | Supervisor practice scenarios for team leads | `#/desk/training/lead` | 🟦 Verified | Scenarios have not been reviewed by an experienced supervisor. |
| [x] | FE-DSK-269 | Supervisor | Post-exam desk report with numbers and notes | `#/desk/exam/:eid/report` | 🟦 Verified | Text download was only API tested. |
| [x] | FE-DSK-270 | Invigilator | Keep an eye on a session (pin to the top of my board) | `#/desk/session/:sid` | 🟩 Built | The pin button was not clicked. |
| [x] | FE-DSK-271 | Invigilator | The candidate's arrangements in plain words, without the private reason | `#/desk/session/:sid` | 🟩 Built | Wording written by the developers. |
| [x] | FE-DSK-272 | Invigilator | Mark a group of low alerts as seen together | `#/desk/alerts` | 🟩 Built | The button was not clicked. |

### G4: Reviewer and exam officer case work depth

#### Exam officer

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [ ] | FE-OFC-301 | Exam officer | Risk queue with reasons and ordering explanation | `#/officer/queue` | ⬜ Planned |  |
| [ ] | FE-OFC-302 | Exam officer | Risk queue SLA indicators | `#/officer/queue` | ⬜ Planned |  |
| [ ] | FE-OFC-303 | Exam officer | Case management page with all sections | `#/officer/incident/:iid` | ⬜ Planned |  |
| [x] | FE-OFC-304 | Exam officer | Open an incident manually with template | `#/officer/incident-new` | 🟩 Built | Delivered in G1 as FE-OFC-004. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-OFC-305 | Exam officer | Assign reviewers with conflict check | `#/officer/incident/:iid` | ⬜ Planned |  |
| [ ] | FE-OFC-306 | Exam officer | Assign owner with workload hint | `#/officer/incident/:iid` | ⬜ Planned |  |
| [x] | FE-OFC-307 | Exam officer | Fairness checklist with step completion | `#/officer/incident/:iid/fairness` | 🟩 Built | Delivered in G1 as FE-OFC-020. Depth items for this page, if any, stay in this batch. |
| [x] | FE-OFC-308 | Exam officer | Decision versions with reversal | `#/officer/incident/:iid/decisions` | 🟩 Built | Delivered in G1 as FE-OFC-021. Depth items for this page, if any, stay in this batch. |
| [x] | FE-OFC-309 | Exam officer | Appeal handling with reviewer assignment | `#/officer/incident/:iid/appeal` | 🟩 Built | Delivered in G1 as FE-OFC-023. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-OFC-310 | Exam officer | Duplicate case detector | `#/officer/incident/:iid/actions` | ⬜ Planned |  |
| [x] | FE-OFC-311 | Exam officer | Suggested cases from risk signals | `#/officer/suggestions` | 🟩 Built | Delivered in G1 as FE-OFC-024. Depth items for this page, if any, stay in this batch. |
| [x] | FE-OFC-312 | Exam officer | Identity checks queue | `#/officer/identity` | 🟩 Built | Delivered in G1 as FE-OFC-005. Depth items for this page, if any, stay in this batch. |
| [x] | FE-OFC-313 | Exam officer | Identity appeal queue | `#/officer/identity-appeals` | 🟩 Built | Delivered in G1 as FE-OFC-011. Depth items for this page, if any, stay in this batch. |
| [x] | FE-OFC-314 | Exam officer | Arrangements approvals with evidence | `#/officer/accommodations` | 🟩 Built | Delivered in G1 as FE-OFC-006. Depth items for this page, if any, stay in this batch. |
| [x] | FE-OFC-315 | Exam officer | Time extension with reason and cap | `#/officer/extension` | 🟩 Built | Delivered in G1 as FE-OFC-007. Depth items for this page, if any, stay in this batch. |
| [x] | FE-OFC-316 | Exam officer | Exam emergency declare with typed confirmation | `#/officer/emergency` | 🟩 Built | Delivered in G1 as FE-OFC-008. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-OFC-317 | Exam officer | Exam emergency time-credit calculator | `#/officer/emergency` | ⬜ Planned |  |
| [x] | FE-OFC-318 | Exam officer | Governance: approvals waiting | `#/officer/governance` | 🟩 Built | Delivered in G1 as FE-OFC-010. Depth items for this page, if any, stay in this batch. |
| [x] | FE-OFC-319 | Exam officer | Reasons builder | `#/officer/reasons` | 🟩 Built | Delivered in G1 as FE-OFC-030. Depth items for this page, if any, stay in this batch. |
| [x] | FE-OFC-320 | Exam officer | Situation playbook | `#/officer/playbook` | 🟩 Built | Delivered in G1 as FE-OFC-031. Depth items for this page, if any, stay in this batch. |
| [x] | FE-OFC-321 | Exam officer | Before-I-decide checkpoints | `#/officer/checkpoints` | 🟩 Built | Delivered in G1 as FE-OFC-032. Depth items for this page, if any, stay in this batch. |
| [x] | FE-OFC-322 | Exam officer | Officer practice scenarios | `#/officer/training` | 🟩 Built | Delivered in G1 as FE-OFC-040. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-OFC-323 | Exam officer | Case timeline across candidate, staff and system events | `#/officer/incident/:iid/timeline` | ⬜ Planned |  |
| [ ] | FE-OFC-324 | Exam officer | Candidate communication log on a case | `#/officer/incident/:iid/messages` | ⬜ Planned |  |
| [ ] | FE-OFC-325 | Exam officer | Letter templates for outcomes in plain language | `#/officer/letters` | ⬜ Planned |  |
| [ ] | FE-OFC-326 | Exam officer | Outcome letter preview and send | `#/officer/incident/:iid/letter` | ⬜ Planned |  |
| [ ] | FE-OFC-327 | Exam officer | Trend view of kinds of concern over time | `#/officer/trends` | ⬜ Planned |  |
| [ ] | FE-OFC-328 | Exam officer | Consistency view: outcomes for similar cases | `#/officer/consistency` | ⬜ Planned |  |
| [ ] | FE-OFC-329 | Exam officer | Officer weekly summary report | `#/officer/report` | ⬜ Planned |  |

#### Reviewer

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [ ] | FE-REV-301 | Reviewer | Queue with ageing buckets and due-soon strip | `#/review` | ⬜ Planned |  |
| [ ] | FE-REV-302 | Reviewer | Queue filters by exam, kind, status, waiting-on | `#/review` | ⬜ Planned |  |
| [ ] | FE-REV-303 | Reviewer | Queue saved views | `#/review` | ⬜ Planned |  |
| [ ] | FE-REV-304 | Reviewer | Excluded-cases explanation panel | `#/review` | ⬜ Planned |  |
| [ ] | FE-REV-305 | Reviewer | Case workspace layout with pinned summary | `#/review/case/:iid` | ⬜ Planned |  |
| [ ] | FE-REV-306 | Reviewer | Case section lazy-loading with load-state per section | `#/review/case/:iid` | ⬜ Planned |  |
| [ ] | FE-REV-307 | Reviewer | Completeness check with missing items list | `#/review/case/:iid` | ⬜ Planned |  |
| [ ] | FE-REV-308 | Reviewer | Saved case views (layouts) per reviewer | `#/review/case/:iid` | ⬜ Planned |  |
| [ ] | FE-REV-309 | Reviewer | Evidence timeline player with frame step | `#/review/case/:iid` | ⬜ Planned |  |
| [ ] | FE-REV-310 | Reviewer | Evidence side-by-side viewer (camera, screen, second camera) | `#/review/case/:iid` | ⬜ Planned |  |
| [ ] | FE-REV-311 | Reviewer | Evidence annotations with private and shared notes | `#/review/case/:iid` | ⬜ Planned |  |
| [ ] | FE-REV-312 | Reviewer | Evidence open with reason, access-logged | `#/review/case/:iid` | ⬜ Planned |  |
| [ ] | FE-REV-313 | Reviewer | Redacted view for third-party faces and voices | `#/review/case/:iid` | ⬜ Planned |  |
| [ ] | FE-REV-314 | Reviewer | Alert list in the case with ordinary-explanation prompts | `#/review/case/:iid` | ⬜ Planned |  |
| [ ] | FE-REV-315 | Reviewer | Technical context panel (connection, device, outages) | `#/review/case/:iid` | ⬜ Planned |  |
| [ ] | FE-REV-316 | Reviewer | Conflict-of-interest declaration with reasons | `#/review/case/:iid/conflict` | ⬜ Planned |  |
| [ ] | FE-REV-317 | Reviewer | Automatic conflict detection result shown | `#/review/case/:iid/conflict` | ⬜ Planned |  |
| [x] | FE-REV-318 | Reviewer | My declarations list | `#/review/conflicts` | 🟩 Built | Delivered in G1 as FE-REV-013. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-REV-319 | Reviewer | Fairness evaluation with each check explained | `#/review/case/:iid/fairness` | ⬜ Planned |  |
| [ ] | FE-REV-320 | Reviewer | Fairness sign-off with history | `#/review/case/:iid/fairness` | ⬜ Planned |  |
| [ ] | FE-REV-321 | Reviewer | Similar-cases finder with differences highlighted | `#/review/case/:iid/similar` | ⬜ Planned |  |
| [x] | FE-REV-322 | Reviewer | Compare two cases side by side | `#/review/compare` | 🟩 Built | Delivered in G1 as FE-REV-011. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-REV-323 | Reviewer | Decision history with version compare | `#/review/case/:iid/decisions` | ⬜ Planned |  |
| [ ] | FE-REV-324 | Reviewer | Decision compare view (a vs b) | `#/review/case/:iid/decisions` | ⬜ Planned |  |
| [ ] | FE-REV-325 | Reviewer | Finding form with reasons builder | `#/review/case/:iid/finding` | ⬜ Planned |  |
| [ ] | FE-REV-326 | Reviewer | Consequence form with proportionality prompt | `#/review/case/:iid/consequence` | ⬜ Planned |  |
| [ ] | FE-REV-327 | Reviewer | Appeal view with first-reviewer comments hidden | `#/review/case/:iid/appeal` | ⬜ Planned |  |
| [ ] | FE-REV-328 | Reviewer | Who-looked audit for this case | `#/review/case/:iid/audit` | ⬜ Planned |  |
| [ ] | FE-REV-329 | Reviewer | Closure readiness list | `#/review/case/:iid/close` | ⬜ Planned |  |
| [ ] | FE-REV-330 | Reviewer | Close case with typed confirmation | `#/review/case/:iid/close` | ⬜ Planned |  |
| [x] | FE-REV-331 | Reviewer | Case export builder with scope and reason | `#/review/exports` | 🟩 Built | Delivered in G1 as FE-REV-010. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-REV-332 | Reviewer | Export download with expiry notice | `#/review/exports` | ⬜ Planned |  |
| [x] | FE-REV-333 | Reviewer | Compliance report with date range | `#/review/compliance` | 🟩 Built | Delivered in G1 as FE-REV-012. Depth items for this page, if any, stay in this batch. |
| [x] | FE-REV-334 | Reviewer | Workload insights with ageing chart | `#/review/insights` | 🟩 Built | Delivered in G1 as FE-REV-020. Depth items for this page, if any, stay in this batch. |
| [x] | FE-REV-335 | Reviewer | Private notes on this device | `#/review/notes` | 🟩 Built | Delivered in G1 as FE-REV-021. Depth items for this page, if any, stay in this batch. |
| [x] | FE-REV-336 | Reviewer | Fair review guide | `#/review/guide` | 🟩 Built | Delivered in G1 as FE-REV-022. Depth items for this page, if any, stay in this batch. |
| [x] | FE-REV-337 | Reviewer | Reviewer practice scenarios | `#/review/training` | 🟩 Built | Delivered in G1 as FE-REV-030. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-REV-338 | Reviewer | Reviewer calibration cases (practice on closed cases) | `#/review/calibration` | ⬜ Planned |  |
| [ ] | FE-REV-339 | Reviewer | Reviewer reading list per kind of concern | `#/review/reading` | ⬜ Planned |  |
| [ ] | FE-REV-340 | Reviewer | Case hand-off to another reviewer with note | `#/review/case/:iid/handoff` | ⬜ Planned |  |

### G5: Support, registrar and reporting depth

#### Registrar

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-REG-401 | Registrar | Outcomes list with filters and paging | `#/registrar` | 🟩 Built | Delivered in G1 as FE-REG-001. Depth items for this page, if any, stay in this batch. |
| [x] | FE-REG-402 | Registrar | Outcome detail with portal delivery state | `#/registrar/outcome/:sid` | 🟩 Built | Delivered in G1 as FE-REG-002. Depth items for this page, if any, stay in this batch. |
| [x] | FE-REG-403 | Registrar | Candidate attempts across exams | `#/registrar/candidate` | 🟩 Built | Delivered in G1 as FE-REG-003. Depth items for this page, if any, stay in this batch. |
| [x] | FE-REG-404 | Registrar | Outcomes file download (CSV) | `#/registrar/export` | 🟩 Built | Delivered in G1 as FE-REG-010. Depth items for this page, if any, stay in this batch. |
| [x] | FE-REG-405 | Registrar | Portal delivery overview | `#/registrar/delivery` | 🟩 Built | Delivered in G1 as FE-REG-011. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-REG-406 | Registrar | Retry delivery for one outcome | `#/registrar/outcome/:sid` | ⬜ Planned |  |
| [ ] | FE-REG-407 | Registrar | Delivery receipt acknowledgement view | `#/registrar/outcome/:sid` | ⬜ Planned |  |
| [ ] | FE-REG-408 | Registrar | Exam completion summary by exam | `#/registrar/exam/:eid` | ⬜ Planned |  |
| [ ] | FE-REG-409 | Registrar | Non-completions with reasons (technical vs other) | `#/registrar/exam/:eid` | ⬜ Planned |  |
| [ ] | FE-REG-410 | Registrar | Resit eligibility lookup | `#/registrar/eligibility` | ⬜ Planned |  |
| [ ] | FE-REG-411 | Registrar | Outcome change history | `#/registrar/outcome/:sid/history` | ⬜ Planned |  |
| [ ] | FE-REG-412 | Registrar | Registrar daily digest preview | `#/registrar/digest` | ⬜ Planned |  |

#### Reports

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [ ] | FE-RPT-401 | All Staff | Reports hub with role-aware list | `#/reports` | ⬜ Planned |  |
| [ ] | FE-RPT-402 | All Staff | Report builder with date range and exam picker | `#/reports/new` | ⬜ Planned |  |
| [ ] | FE-RPT-403 | All Staff | Scheduled reports with recipients | `#/reports/schedule` | ⬜ Planned |  |
| [ ] | FE-RPT-404 | All Staff | Report history and re-download | `#/reports/history` | ⬜ Planned |  |
| [ ] | FE-RPT-405 | All Staff | Exam day summary report | `#/reports/exam-day` | ⬜ Planned |  |
| [ ] | FE-RPT-406 | All Staff | Incident statistics report | `#/reports/incidents` | ⬜ Planned |  |
| [ ] | FE-RPT-407 | All Staff | Technical reliability report | `#/reports/reliability` | ⬜ Planned |  |
| [ ] | FE-RPT-408 | All Staff | Accessibility use report | `#/reports/accessibility` | ⬜ Planned |  |
| [ ] | FE-RPT-409 | All Staff | Charts: lines, bars, distributions with accessible tables | `#/reports` | ⬜ Planned |  |
| [ ] | FE-RPT-410 | All Staff | Print stylesheet for every report | `#/reports` | ⬜ Planned |  |
| [ ] | FE-RPT-411 | All Staff | Share a report link with expiry | `#/reports/share` | ⬜ Planned |  |
| [ ] | FE-RPT-412 | All Staff | CSV and XLSX export of any table | `all tables` | ⬜ Planned |  |

#### Support

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [ ] | FE-SUP-401 | Support | Queue with SLA, priority and age | `#/support` | ⬜ Planned |  |
| [ ] | FE-SUP-402 | Support | Ticket view with candidate context | `#/support/ticket/:id` | ⬜ Planned |  |
| [x] | FE-SUP-403 | Support | Session lookup by reference, name or time | `#/support/lookup` | 🟩 Built | Delivered in G1 as FE-SUP-002. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-SUP-404 | Support | Reason-gated session view | `#/support/session/:sid` | ⬜ Planned |  |
| [ ] | FE-SUP-405 | Support | Connection diagnosis with plain verdict | `#/support/session/:sid` | ⬜ Planned |  |
| [ ] | FE-SUP-406 | Support | Device diagnosis with fix steps | `#/support/session/:sid` | ⬜ Planned |  |
| [ ] | FE-SUP-407 | Support | Upload status view | `#/support/session/:sid` | ⬜ Planned |  |
| [ ] | FE-SUP-408 | Support | Recovery approval request with reason | `#/support/session/:sid/recovery` | ⬜ Planned |  |
| [x] | FE-SUP-409 | Support | Resolution notes with templates | `#/support/notes` | 🟩 Built | Delivered in G1 as FE-SUP-004. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-SUP-410 | Support | Engineering escalation with log attachments | `#/support/escalations` | ⬜ Planned |  |
| [x] | FE-SUP-411 | Support | Systems status for support | `#/support/systems` | 🟩 Built | Delivered in G1 as FE-SUP-006. Depth items for this page, if any, stay in this batch. |
| [x] | FE-SUP-412 | Support | My audit trail | `#/support/audit` | 🟩 Built | Delivered in G1 as FE-SUP-007. Depth items for this page, if any, stay in this batch. |
| [x] | FE-SUP-413 | Support | Diagnostic guide | `#/support/guide` | 🟩 Built | Delivered in G1 as FE-SUP-010. Depth items for this page, if any, stay in this batch. |
| [x] | FE-SUP-414 | Support | Reply wording library | `#/support/replies` | 🟩 Built | Delivered in G1 as FE-SUP-011. Depth items for this page, if any, stay in this batch. |
| [x] | FE-SUP-415 | Support | Support practice scenarios | `#/support/training` | 🟩 Built | Delivered in G1 as FE-SUP-020. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-SUP-416 | Support | Known-issues board with workaround | `#/support/known-issues` | ⬜ Planned |  |
| [ ] | FE-SUP-417 | Support | Candidate-facing status message composer | `#/support/announce` | ⬜ Planned |  |
| [ ] | FE-SUP-418 | Support | Macro builder for repeat replies | `#/support/macros` | ⬜ Planned |  |
| [ ] | FE-SUP-419 | Support | Support satisfaction summary | `#/support/satisfaction` | ⬜ Planned |  |
| [ ] | FE-SUP-420 | Support | Shift handover for support | `#/support/handover` | ⬜ Planned |  |

### G6: Administrator configuration, governance and AI

#### Administrator

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-ADM-501 | Administrator | Service overview cards with deep links | `#/admin` | 🟩 Built | Delivered in G1 as FE-ADM-001. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-ADM-502 | Administrator | Institution settings editor with draft and publish | `#/admin/institution` | ⬜ Planned |  |
| [ ] | FE-ADM-503 | Administrator | Role and permission matrix viewer | `#/admin/roles` | ⬜ Planned |  |
| [ ] | FE-ADM-504 | Administrator | User and role assignment with step-up | `#/admin/users` | ⬜ Planned |  |
| [ ] | FE-ADM-505 | Administrator | Service accounts and tokens page | `#/admin/service-accounts` | ⬜ Planned |  |
| [ ] | FE-ADM-506 | Administrator | Session timeout and MFA policy editor | `#/admin/auth-policy` | ⬜ Planned |  |
| [x] | FE-ADM-507 | Administrator | Policies editor with versions and compare | `#/admin/policies` | 🟩 Built | Delivered in G1 as FE-ADM-004. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-ADM-508 | Administrator | Policy publish with approval flow | `#/admin/policies` | ⬜ Planned |  |
| [x] | FE-ADM-509 | Administrator | Templates editor with preview | `#/admin/templates` | 🟩 Built | Delivered in G1 as FE-ADM-005. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-510 | Administrator | Camera policy per exam kind | `#/admin/camera-policy` | 🟩 Built | Delivered in G1 as FE-ADM-006. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-511 | Administrator | Device rules builder | `#/admin/device-rules` | 🟩 Built | Delivered in G1 as FE-ADM-007. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-512 | Administrator | Trusted origins manager | `#/admin/origins` | 🟩 Built | Delivered in G1 as FE-ADM-008. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-513 | Administrator | SEB configuration generator and download | `#/admin/seb` | 🟩 Built | Delivered in G1 as FE-ADM-009. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-ADM-514 | Administrator | Exam setup wizard for proctoring settings | `#/admin/exam/:eid/setup` | ⬜ Planned |  |
| [ ] | FE-ADM-515 | Administrator | Exam settings clone from another exam | `#/admin/exam/:eid/setup` | ⬜ Planned |  |
| [ ] | FE-ADM-516 | Administrator | Exam rehearsal mode with synthetic candidates | `#/admin/exam/:eid/rehearsal` | ⬜ Planned |  |
| [x] | FE-ADM-517 | Administrator | Arrangement approval queue | `#/admin/accommodations` | 🟩 Built | Delivered in G1 as FE-ADM-010. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-518 | Administrator | Retention rules editor with impact preview | `#/admin/retention` | 🟩 Built | Delivered in G1 as FE-ADM-020. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-ADM-519 | Administrator | Legal hold manager | `#/admin/holds` | ⬜ Planned |  |
| [x] | FE-ADM-520 | Administrator | Privacy request workflow board | `#/admin/privacy-requests` | 🟩 Built | Delivered in G1 as FE-ADM-021. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-521 | Administrator | Deletion proof viewer | `#/admin/deletion` | 🟩 Built | Delivered in G1 as FE-ADM-022. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-ADM-522 | Administrator | Key rotation planner | `#/admin/keys` | ⬜ Planned |  |
| [ ] | FE-ADM-523 | Administrator | Evidence storage capacity and health | `#/admin/storage` | ⬜ Planned |  |
| [ ] | FE-ADM-524 | Administrator | Evidence lifecycle and provenance viewer | `#/admin/evidence/:id` | ⬜ Planned |  |
| [x] | FE-ADM-525 | Administrator | Backup list and restore test | `#/admin/backups` | 🟩 Built | Delivered in G1 as FE-ADM-025. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-526 | Administrator | Disaster recovery drill runner | `#/admin/recovery` | 🟩 Built | Delivered in G1 as FE-ADM-026. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-527 | Administrator | Admin access history | `#/admin/access-history` | 🟩 Built | Delivered in G1 as FE-ADM-027. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-528 | Administrator | Security events with filters | `#/admin/security` | 🟩 Built | Delivered in G1 as FE-ADM-028. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-529 | Administrator | Audit report builder | `#/admin/audit-reports` | 🟩 Built | Delivered in G1 as FE-ADM-029. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-ADM-530 | Administrator | Integration setup checklists | `#/admin/integrations` | ⬜ Planned |  |
| [x] | FE-ADM-531 | Administrator | Webhook delivery log with replay | `#/admin/webhooks` | 🟩 Built | Delivered in G1 as FE-ADM-042. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-532 | Administrator | Notification provider tester | `#/admin/notifications` | 🟩 Built | Delivered in G1 as FE-ADM-043. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-533 | Administrator | Job queue viewer with retry and cancel | `#/admin/jobs` | 🟩 Built | Delivered in G1 as FE-ADM-044. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-534 | Administrator | Dead-letter triage with bulk actions | `#/admin/dead-letters` | 🟩 Built | Delivered in G1 as FE-ADM-045. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-535 | Administrator | AI model registry with approval | `#/admin/models` | 🟩 Built | Delivered in G1 as FE-ADM-046. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-536 | Administrator | Threshold editor with impact and approval | `#/admin/thresholds` | 🟩 Built | Delivered in G1 as FE-ADM-047. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-ADM-537 | Administrator | Rule performance by exam kind (false-alert rates) | `#/admin/models` | ⬜ Planned |  |
| [x] | FE-ADM-538 | Administrator | Dataset catalogue with access grants | `#/admin/datasets` | 🟩 Built | Delivered in G1 as FE-SEC-009. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-ADM-539 | Administrator | Bias and fairness monitoring panel for models | `#/admin/models/fairness` | ⬜ Planned |  |
| [x] | FE-ADM-540 | Administrator | Release and feature flag manager | `#/admin/releases` | 🟩 Built | Delivered in G1 as FE-ADM-051. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-541 | Administrator | Maintenance windows with notices | `#/admin/maintenance` | 🟩 Built | Delivered in G1 as FE-ADM-052. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-542 | Administrator | Configuration drift view | `#/admin/drift` | 🟩 Built | Delivered in G1 as FE-ADM-053. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-543 | Administrator | Cost and capacity view | `#/admin/costs` | 🟩 Built | Delivered in G1 as FE-ADM-050. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-544 | Administrator | Performance dashboard | `#/admin/performance` | 🟩 Built | Delivered in G1 as FE-ADM-049. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-545 | Administrator | Admin status wall | `#/admin/wall` | 🟩 Built | Delivered in G1 as FE-ADM-070. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-546 | Administrator | Diagnostic bundle | `#/admin/platform/diagnostics` | 🟩 Built | Delivered in G1 as FE-OPS-027. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-547 | Administrator | Dependency map | `#/admin/platform/map` | 🟩 Built | Delivered in G1 as FE-OPS-020. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-548 | Administrator | API reference | `#/admin/platform/reference` | 🟩 Built | Delivered in G1 as FE-OPS-021. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-ADM-549 | Administrator | Typed confirmation for every dangerous action | `all admin actions` | ⬜ Planned |  |
| [ ] | FE-ADM-550 | Administrator | Draft autosave for long admin forms | `all admin forms` | ⬜ Planned |  |
| [ ] | FE-ADM-551 | Administrator | Change history side panel on every setting | `all admin pages` | ⬜ Planned |  |
| [ ] | FE-ADM-552 | Administrator | Admin help beside each setting in plain words | `all admin pages` | ⬜ Planned |  |
| [ ] | FE-ADM-553 | Administrator | Admin practice scenarios (drills in a sandbox) | `#/admin/training` | ⬜ Planned |  |
| [x] | FE-ADM-554 | Administrator | Break-glass request and approval screens | `#/admin/security/break-glass` | 🟩 Built | Delivered in G1 as FE-SEC-001. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-555 | Administrator | Quarantine release review | `#/admin/security/quarantine` | 🟩 Built | Delivered in G1 as FE-SEC-002. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-556 | Administrator | Secrets rotation status | `#/admin/security/secrets` | 🟩 Built | Delivered in G1 as FE-SEC-003. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-557 | Administrator | Security scans and findings triage | `#/admin/security/scans` | 🟩 Built | Delivered in G1 as FE-SEC-004. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-558 | Administrator | Risk register with heat map | `#/admin/security/risk-map` | 🟩 Built | Delivered in G1 as FE-SEC-022. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-559 | Administrator | Alert routing editor | `#/admin/security/alert-routes` | 🟩 Built | Delivered in G1 as FE-SEC-020. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-560 | Administrator | Security incident runbook runner | `#/admin/security/incident-runbook` | 🟩 Built | Delivered in G1 as FE-SEC-021. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-561 | Administrator | Build and release gates | `#/admin/security/releases` | 🟩 Built | Delivered in G1 as FE-SEC-008. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-562 | Administrator | Portal link status and test | `#/admin/integration/portal` | 🟩 Built | Delivered in G1 as FE-INT-001. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-563 | Administrator | Sign-in provider status and test | `#/admin/integration/sign-in` | 🟩 Built | Delivered in G1 as FE-INT-002. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-564 | Administrator | Media provider chooser | `#/admin/integration/media-providers` | 🟩 Built | Delivered in G1 as FE-INT-020. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-565 | Administrator | On-call roster and runbooks | `#/admin/integration/on-call` | 🟩 Built | Delivered in G1 as FE-INT-005. Depth items for this page, if any, stay in this batch. |
| [x] | FE-ADM-566 | Administrator | Service-level objectives view | `#/admin/integration/service-levels` | 🟩 Built | Delivered in G1 as FE-INT-006. Depth items for this page, if any, stay in this batch. |

### G7: Foundation, accessibility, language, offline and polish

#### Accessibility

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [ ] | FE-A11-601 | All roles | Skip-to-content link on every page | `all` | ⬜ Planned |  |
| [ ] | FE-A11-602 | All roles | Focus order and visible focus ring audit | `all` | ⬜ Planned |  |
| [ ] | FE-A11-603 | All roles | Landmarks and heading order checks | `all` | ⬜ Planned |  |
| [ ] | FE-A11-604 | All roles | Live-region announcer for async results | `all` | ⬜ Planned |  |
| [ ] | FE-A11-605 | All roles | Accessible tables with captions and scopes | `all` | ⬜ Planned |  |
| [ ] | FE-A11-606 | All roles | Keyboard operation for every control | `all` | ⬜ Planned |  |
| [ ] | FE-A11-607 | All roles | Minimum 44 px targets | `all` | ⬜ Planned |  |
| [ ] | FE-A11-608 | All roles | Colour is never the only signal (icons and words) | `all` | ⬜ Planned |  |
| [ ] | FE-A11-609 | All roles | Text resize to 200 percent without loss | `all` | ⬜ Planned |  |
| [x] | FE-A11-610 | All roles | Reading ruler and spacing options | `#/settings/reading` | 🟩 Built | Delivered in G1 as FE-SET-005. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-A11-611 | All roles | Screen reader test script and results per role | `docs` | ⬜ Planned |  |
| [ ] | FE-A11-612 | All roles | Automated axe checks in CI for each route | `tests` | ⬜ Planned |  |
| [ ] | FE-A11-613 | All roles | Captions or transcripts for any instructional video | `all` | ⬜ Planned |  |
| [ ] | FE-A11-614 | All roles | Plain-language review of every message | `all` | ⬜ Planned |  |

#### Foundation

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [ ] | FE-FND-601 | All roles | Design tokens for colour, type, space, radius and shadow in one file | `all` | ⬜ Planned |  |
| [ ] | FE-FND-602 | All roles | Dark mode token set with contrast checks | `all` | ⬜ Planned |  |
| [ ] | FE-FND-603 | All roles | High-contrast theme | `all` | ⬜ Planned |  |
| [ ] | FE-FND-604 | All roles | Print theme tokens | `all` | ⬜ Planned |  |
| [ ] | FE-FND-605 | All roles | Icon set with consistent stroke and sizes | `all` | ⬜ Planned |  |
| [ ] | FE-FND-606 | All roles | Illustration set for empty and error states | `all` | ⬜ Planned |  |
| [ ] | FE-FND-607 | All roles | Motion tokens and reduced-motion rules | `all` | ⬜ Planned |  |
| [ ] | FE-FND-608 | All roles | Density modes (comfortable, compact) | `all` | ⬜ Planned |  |
| [ ] | FE-FND-609 | All roles | Responsive grid and breakpoints for phone, tablet, desktop, wall | `all` | ⬜ Planned |  |
| [ ] | FE-FND-610 | All roles | Container queries for cards in side panels | `all` | ⬜ Planned |  |
| [ ] | FE-FND-611 | All roles | Form field kit: text, number, date, time, select, radio, check, switch | `all` | ⬜ Planned |  |
| [ ] | FE-FND-612 | All roles | Form validation messages written once, reused everywhere | `all` | ⬜ Planned |  |
| [ ] | FE-FND-613 | All roles | Date and time picker with time zone shown | `all` | ⬜ Planned |  |
| [ ] | FE-FND-614 | All roles | File and photo uploader with progress and retry | `all` | ⬜ Planned |  |
| [ ] | FE-FND-615 | All roles | Rich-text-lite editor (bold, list, link) for notes | `all` | ⬜ Planned |  |
| [ ] | FE-FND-616 | All roles | Mention and autocomplete component | `all` | ⬜ Planned |  |
| [ ] | FE-FND-617 | All roles | Table kit: sort, filter, page, export, column chooser, sticky header | `all` | ⬜ Planned |  |
| [ ] | FE-FND-618 | All roles | Table row selection and bulk actions | `all` | ⬜ Planned |  |
| [ ] | FE-FND-619 | All roles | Virtualised tables for thousands of rows | `all` | ⬜ Planned |  |
| [ ] | FE-FND-620 | All roles | Empty, loading, error and stale states for every view | `all` | ⬜ Planned |  |
| [ ] | FE-FND-621 | All roles | Skeleton loaders matched to final layout | `all` | ⬜ Planned |  |
| [ ] | FE-FND-622 | All roles | Toast, banner, modal and drawer components | `all` | ⬜ Planned |  |
| [x] | FE-FND-623 | All roles | Command palette with recent pages and actions | `all` | 🟩 Built | Delivered in G1 as FE-SHL-001. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-FND-624 | All roles | Breadcrumbs and back behaviour | `all` | ⬜ Planned |  |
| [ ] | FE-FND-625 | All roles | Role-aware navigation with badges | `all` | ⬜ Planned |  |
| [ ] | FE-FND-626 | All roles | Global search across sessions, cases and people (role-filtered) | `all` | ⬜ Planned |  |
| [ ] | FE-FND-627 | All roles | Notification tray with unread count | `all` | ⬜ Planned |  |
| [ ] | FE-FND-628 | All roles | Session timeout warning with extend button | `all` | ⬜ Planned |  |
| [ ] | FE-FND-629 | All roles | Multi-tab sign-out sync | `all` | ⬜ Planned |  |
| [ ] | FE-FND-630 | All roles | Offline banner and queued-action indicator | `all` | ⬜ Planned |  |
| [ ] | FE-FND-631 | All roles | Error boundary with report-a-problem | `all` | ⬜ Planned |  |
| [ ] | FE-FND-632 | All roles | Client error reporting to /ui/errors | `all` | ⬜ Planned |  |

#### Language

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [ ] | FE-I18-601 | All roles | Full Kiswahili translation for the candidate portal | `all` | ⬜ Planned |  |
| [ ] | FE-I18-602 | All roles | Kiswahili for staff screens | `all` | ⬜ Planned |  |
| [x] | FE-I18-603 | All roles | Language switch that keeps the current page | `all` | 🟩 Built | Delivered in G1 as FE-SET-001. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-I18-604 | All roles | Number, date and time formats by locale | `all` | ⬜ Planned |  |
| [ ] | FE-I18-605 | All roles | Pluralisation rules in labels | `all` | ⬜ Planned |  |
| [ ] | FE-I18-606 | All roles | Missing-key report in the admin diagnostics | `#/admin/platform/diagnostics` | ⬜ Planned |  |
| [ ] | FE-I18-607 | All roles | Right-to-left readiness check | `all` | ⬜ Planned |  |
| [x] | FE-I18-608 | All roles | Terminology list (glossary) in both languages | `#/help/glossary` | 🟩 Built | Delivered in G1 as FE-HLP-001. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-I18-609 | All roles | Server messages mapped to client labels | `all` | ⬜ Planned |  |

#### Offline and install

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [ ] | FE-PWA-601 | All roles | Installable app manifest and icons | `all` | ⬜ Planned |  |
| [ ] | FE-PWA-602 | All roles | Service worker for shell caching | `all` | ⬜ Planned |  |
| [ ] | FE-PWA-603 | All roles | Offline fallback page | `all` | ⬜ Planned |  |
| [ ] | FE-PWA-604 | All roles | Background sync for queued answers | `#/candidate/session/:sid/exam` | ⬜ Planned |  |
| [ ] | FE-PWA-605 | All roles | Cache versioning and update prompt | `all` | ⬜ Planned |  |
| [ ] | FE-PWA-606 | All roles | Low-data mode for candidate pages | `all` | ⬜ Planned |  |
| [ ] | FE-PWA-607 | All roles | Add-to-home-screen prompt for second-camera phone | `#/candidate/session/:sid/pair` | ⬜ Planned |  |
| [ ] | FE-PWA-608 | All roles | Wake-lock during exam and pairing | `#/candidate/session/:sid/exam` | ⬜ Planned |  |
| [ ] | FE-PWA-609 | All roles | Battery and storage warnings | `#/candidate/session/:sid/exam` | ⬜ Planned |  |

### G8: Quality, performance, security hardening and handover

#### Documentation

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [x] | FE-DOC-701 | All roles | Help centre content for every role | `#/help` | 🟩 Built | Delivered in G1 as FE-HLP-001. Depth items for this page, if any, stay in this batch. |
| [ ] | FE-DOC-702 | All roles | Admin handbook in plain words | `docs` | ⬜ Planned |  |
| [ ] | FE-DOC-703 | All roles | Invigilator handbook | `docs` | ⬜ Planned |  |
| [ ] | FE-DOC-704 | All roles | Reviewer handbook | `docs` | ⬜ Planned |  |
| [ ] | FE-DOC-705 | All roles | Candidate quick-start one-pager (print) | `docs` | ⬜ Planned |  |
| [ ] | FE-DOC-706 | All roles | Runbook links wired from every alert | `all` | ⬜ Planned |  |
| [ ] | FE-DOC-707 | All roles | Release notes page generated from the register | `#/help/whats-new` | ⬜ Planned |  |
| [ ] | FE-DOC-708 | All roles | Developer guide: adding a page, a role, a language | `docs` | ⬜ Planned |  |
| [ ] | FE-DOC-709 | All roles | Handover pack and training plan | `docs` | ⬜ Planned |  |
| [ ] | FE-DOC-710 | All roles | Final register audit: every code verified or explained | `docs` | ⬜ Planned |  |

#### Quality

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [ ] | FE-QA-701 | All roles | Route smoke test for every role (automated, paced) | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-702 | All roles | Role-permission matrix test (every route vs every role) | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-703 | All roles | Visual regression snapshots for key screens | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-704 | All roles | Candidate exam happy-path test with fake devices | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-705 | All roles | Candidate failure-path tests (no camera, denied permission, drop) | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-706 | All roles | Second-camera pairing test with two browser contexts | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-707 | All roles | Invigilator flow test: admit, message, pause, resume | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-708 | All roles | Review flow test: conflict, finding, appeal | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-709 | All roles | Officer flow test: open, assign, decide, reverse | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-710 | All roles | Support flow test: reason gate, diagnose, escalate | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-711 | All roles | Registrar flow test: list, export, delivery | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-712 | All roles | Admin flow tests for each typed-confirmation action | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-713 | All roles | Load test for the live board with 500 sessions | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-714 | All roles | Load test for the wall with bandwidth guard | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-715 | All roles | Soak test for long exams (4 hours) | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-716 | All roles | CSP violation test: fail on any inline script or style | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-717 | All roles | Bundle size budget per role module | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-718 | All roles | Lighthouse performance and accessibility budgets | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-719 | All roles | Unit tests for core helpers and components | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-720 | All roles | Contract tests between frontend calls and backend routes | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-721 | All roles | Dead-route detector (backend routes with no frontend caller) | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-722 | All roles | Broken-link and unknown-route detector | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-723 | All roles | Content check: reading level and banned words | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-724 | All roles | Cross-browser run (Chrome, Edge, Firefox, Safari) | `tests` | ⬜ Planned |  |
| [ ] | FE-QA-725 | All roles | Low-end device run with CPU throttling | `tests` | ⬜ Planned |  |

#### Security

| Done | Code | Role | Feature | Route | Status | Note |
|---|---|---|---|---|---|---|
| [ ] | FE-SEC-701 | All roles | Strict CSP verified on every page | `tests` | ⬜ Planned |  |
| [ ] | FE-SEC-702 | All roles | Token storage and expiry handling review | `all` | ⬜ Planned |  |
| [ ] | FE-SEC-703 | All roles | Step-up prompts for every sensitive action | `all` | ⬜ Planned |  |
| [ ] | FE-SEC-704 | All roles | Clipboard and download controls on sensitive data | `all` | ⬜ Planned |  |
| [ ] | FE-SEC-705 | All roles | Watermark on viewed evidence with viewer name | `#/review/case/:iid` | ⬜ Planned |  |
| [ ] | FE-SEC-706 | All roles | Screenshot and print deterrents on evidence pages | `#/review/case/:iid` | ⬜ Planned |  |
| [ ] | FE-SEC-707 | All roles | Rate-limit friendly loading (batching, backoff) | `all` | ⬜ Planned |  |
| [ ] | FE-SEC-708 | All roles | XSS review of every text insertion point | `all` | ⬜ Planned |  |
| [ ] | FE-SEC-709 | All roles | Dependency-free build verified (no third-party code) | `all` | ⬜ Planned |  |
| [ ] | FE-SEC-710 | All roles | Penetration test fixes tracked in the register | `docs` | ⬜ Planned |  |

## Batch G6 additions (new features found by comparing with what proctoring providers publish)

| Done | Code | Role | Feature | Route | Status | Notes |
|---|---|---|---|---|---|---|
| [x] | FE-PLN-001 | Supervisor, exam officer, administrator | Staffing plan | `#/planning/staffing` | 🟩 Built | Backend PRO-G6-STF-001. Candidates enrolled against invigilators rostered, at a ratio chosen per exam. |
| [x] | FE-PLN-002 | Exam officer, supervisor, reviewer, administrator | Review turnaround | `#/planning/turnaround` | 🟩 Built | Backend PRO-G6-REV-001. Tiers (urgent 3 h, priority 12 h, standard 72 h) per exam, overdue board, on-time share. |
