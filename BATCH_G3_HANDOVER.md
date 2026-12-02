# Batch G3 handover: invigilator and supervisor live desk depth

Continues from `BATCH_G2_HANDOVER.md`. Register: `docs/G3-REGISTER.md` (rows FE-DSK-201 to FE-DSK-272). Next batch: **G4, reviewer and exam officer case work depth** (FE-REV and FE-OFF rows, register section "G4").

## What was built

| Area | Files | Lines (formatted, raw) |
|---|---|---|
| Back-end services, one per feature | `src/services/g3/` (51 services, code `PRO-G3-DSK-201` to `272`) | 7,085 |
| Routes | `src/api/routes-g3.js` (`/v1/g3/desk/*`, `/v1/g3/sup/*`, about 130 routes) | 396 |
| Migration | `migrations/012_batch_g3.sql` and `.down.sql` (30 new `g3_*` tables, additive only) | 370 |
| Front-end pages | `public/app/g3-*.js` (12 files, loaded through `g3-desk.js`) | 8,910 |
| Styles | `public/app/g3-desk.css` | 495 |
| **Production code** | | **17,256 raw lines, 16,532 non-blank non-comment** |
| Tests | `tests/g3-*.test.js` (5 files, 47 tests) | 2,014 |
| Browser and seed scripts | `scripts/g3-browser-*.py`, `g3-browser-check.sh`, `dev-server-g3.js`, `update-register-g3.py` | 496 |

About half of the production-line count comes from formatting the files with Prettier at 100 columns (the G2 style). Before formatting the production code was about 8,900 lines. No behaviour changed in the formatting step; all tests and browser flows were re-run after it.

Register result: 56 rows built in G3: **33 Verified** (clicked through in Chromium and API tested), **18 Built** (page loads in Chromium with no errors, service API tested), **5 Built, untestable here** (sound, flash, full screen, live screen and second-camera video, wall video quality). Three rows were added because a back end was missing: FE-DSK-270 pins, 271 arrangements in plain words, 272 mark low alerts seen together.

G1 pages replaced by richer ones (route `replaces: true`): board, roster, waiting room, session, alerts, interruptions, connections, candidate questions, handover, wall, escalations, desk home, finding page.

## How to run it

```
npm test                                  # 612 tests in all
scripts/g3-browser-check.sh               # smoke, invigilator flows, supervisor flows in Chromium (about 8 minutes)
node scripts/update-register-g3.py        # rewrites docs/G3-REGISTER.* and the master register rows
```

## Things found and fixed while testing (useful to know)

- The HTTP layer returns only a top-level `body` key of a handler result (`out?.body ?? out`). A service result that has a top-level `body`, `raw` or `httpStatus` key is unwrapped. The broadcast preview returned a bare string until its field was renamed `message`. There is an HTTP-level test for it.
- A semicolon inside a SQL comment broke the migration tester's statement splitter. Keep semicolons out of migration comments.
- `put()` generates an `id`; tables whose key is one of their own columns need `insert()` (added to `_g3.js`).
- A candidate who has passed every check is admitted by the system at once. Bulk admit therefore only lists candidates who are waiting and ready, and never admits one a person has put on hold (this was a real bug, now tested).
- `session.visibility` values are `private` and `staff`, not `team`.
- The merged session timeline gives items a `ref` ("event:12", "alert:id"), not an id; `g3DskTimelineQuery` adds real ids.
- The finding routes need `finding.record` (exam officer). The supervisor role does not hold it, so the G1 page listing supervisors for the finding page was never usable by them; G3 keeps the same two roles and the service refuses anyone without the permission.
- Handover compose needs `handover.manage` (supervisors only), so the invigilator page shows a note instead of the form. The handover rules require the note to mention open alerts or pauses when there are any; the form starts the note with the real counts.

## Test status

Full suite: 565 original tests plus 47 new G3 tests. **8 tests fail and failed before G3** (same 8 in the untouched G2 zip): the unit inventory (B9-REG area has no unit), QA-018, the XSS scanner (QR innerHTML in older pages) and the five UI audits (form labels, focus, announcements, loading states, and the combined audit) over G1 and older pages. G3 files add **no** findings to any of them (checked with `/tmp`-style audit run against only the G3 files: 0 findings). Two existing tests were updated for the new migration: the synthetic migration numbers in `tests/batch6-release-recovery.test.js` moved from 012/013 to 013/014.

## Known limits

- Sound (Web Audio), flash, full screen, and live screen or second-camera video were not checked by a person. The server side of each is tested.
- Wording for risk explanations, alert reference cards, finding options, answer templates, arrangements and the three practice scenarios was written by the developers. The Kiswahili answers are not reviewed by a translator. A supervisor should read all of it before use.
- Escalation waiting-time targets (15 and 30 minutes) are defaults in `PRO-G3-DSK-255`, not College policy.
- Notifications are polled, not pushed (mentions, handovers, broadcasts, questions).
- The Node static handler limits files per address (60 burst). An invigilator page load fetches about 45 module files. Serve `/app/` from nginx or a CDN in production.
- Candidates see a broadcast when their exam page next checks messages (a few seconds); nobody is paged.

## Standing way of working (unchanged)

Write a lot of real code first, then tests, then install and debug. No agents. Mark rows black when they cannot be tested here.
