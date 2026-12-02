# Batch G5 handover: real screens for generated admin pages

**Status: checkpoint, not complete.** The request was 10,000 new frontend lines. This checkpoint delivers about 4,300 lines of
real code (about 4,700 with comments and blanks). Nothing here is a placeholder: every screen was driven against the real
backend in a smoke run (see "How it was checked"). The remaining generated pages are listed below.

## What was found
The administrator and operations area had about 35 pages built by the generic `opsPage`/`autoView` kit: tables dumped as
fields, and actions that asked a person to copy an id out of a table into a text box. Several of those actions could never
work, because the body they sent does not match what the service reads:

| Generated page | What it sent | What the service reads | Effect |
|---|---|---|---|
| Quarantined evidence, decision | `decision: 'release'` | `release: boolean` | Every release was recorded as a rejection |
| Emergency access, request | `reason`, free-text `scope` | `justification` (30+ chars), one of four scopes | Always refused |
| Emergency access, decision | `note` | `approve`, `minutes` | Time limit never set |
| Build and release, rollback plan | no `to` | `to` required | Always refused |
| Evidence, restore | `{}` | `backupDir` required | Always refused |
| Kill switch | reason of 5+ characters | 10+ | Refused for 5 to 9 |
| Risk, add | `likelihood: 'low'` | integer 1 to 5, plus category and owner | Always refused |
| Notice, draft | severity `warning` | info, degraded, outage, resolved | Refused |
| Dataset, register | no sensitivity | sensitivity required | Refused |

Also: the shared request layer treats every 401 as an expired session, but the backend answers 401 `step_up_required` for
guarded actions, so an administrator would have been signed out instead of asked for a code. No screen called
`POST /v1/admin/b6/step-up`. G5 handles it in place (`withStepUp` in `g5-kit.js`).

## What was built (public/app)
| File | Replaces or adds | Register code |
|---|---|---|
| g5-kit.js | step-up, dialog forms, loading, wording (shared) | n/a |
| g5-access.js | Emergency access, quarantined evidence, misuse signals, who watched live video; adds Backup access | FE-SEC-001, 002, 010 |
| g5-release.js | Build and release: readiness, checks, releases and rollback plan, build records, database changes, feature switches | FE-SEC-008 |
| g5-secrets.js | Secret rotation (stage, activate), service credentials (make, revoke), sign someone out | FE-SEC-003 |
| g5-ops.js | Risk register with heat grid and history; notices and planned maintenance | FE-SEC-005, 007 |
| g5-recovery.js | Objectives against reality, drill runner, after-restore checklist | FE-SEC-006 |
| g5-evidence.js | Evidence overview, unfinished uploads, leftover copies, storage; one page per file (life, origin, scan, restore) | FE-INT-004 |
| g5-datasets.js | Datasets and grants, access log, model health, drift baseline and check | FE-SEC-009 |
| g5-background.js | Job queue, dead letters, replay approval, stuck jobs, schedules; events, consumers, parked events, replay, reconcile | FE-OPS-004, 005 |
| g5-ai.js | New page: model registry and two-person approval, deploy and rollback, kill switches, thresholds | FE-OPS-010 |
| g5-admin.js / g5-admin.css | entry (imports g1-admin.js first) and styles | n/a |

The generated AI controls page keeps its analytics (fairness, calibration, cost, minimisation); the new page sits beside it.

## Decisions worth knowing
- Job schedules are read-only. Saving one through the service replaces its stored payload and the service does not return it, so an edit from the UI would silently wipe it.
- Feature switch edit says plainly that saving replaces the allow and deny lists, because the list endpoint does not return them.
- Secret retirement of the old secret is not offered: the service has no listing of it. It stops on its own when the overlap ends.
- Grants (backup, dataset), build records and threshold proposals cannot be listed by the service. The screens show the reference once, with a copy button, and offer "paste a reference" dialogs.
- The generated forms' raw-id boxes are gone from these pages; people are never asked to type an id that a table already shows.

## How it was checked
- `node --test tests/g5-frontend.test.js` (new): house rules, imports resolve, replaced routes exist, load order, UX audit tokens, and the request-body regressions above.
- The platform's own UX audits (responsive, labels, keyboard, focus, announcements, loading) report no findings for G5 files.
- A jsdom smoke run (not shipped; needs jsdom) booted the real backend, seeded data through the real API, rendered all 14 pages and every tab, and drove 20 actions through the real dialogs: approve with step-up (wrong code stays signed in, right code retries and succeeds), risk update and add, notice, switch edit, release record, run checks, dataset register and grant, model approval block, kill switch, threshold proposal, objective, drill step, secret stage, event reconcile, backup self-grant block. No unexpected failed requests.
- **Not done:** no real browser, no visual check, no screen reader, no mobile layout check. jsdom does not paint.

## Still generated (next batches)
Platform: services, sessions, database, notifications, retention, ai-controls analytics. Integration: on-call, media, quality, performance, load. Diagnostics and "more" pages. Officer and desk gaps (extension decisions, evidence release, threads) still need a per-page check, because many apparent gaps were false positives from the route matcher.
