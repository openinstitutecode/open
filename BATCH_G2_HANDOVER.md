# Batch G2 handover: candidate exam-time depth and self-service

G2 takes the candidate side from a first page per step to a full workspace: FE-CAN-101 to 177. Of its 77 rows, 5 were already built in G1, so **72 are new**.
Result (details in `docs/G2-REGISTER.md`): **18 Verified**, **39 Built**, **15 Built but untestable here** (they need a real camera, microphone, screen, phone, mail server or device voice), **0 Partial, 0 Planned**.

## What was built

| Area | Pages (`#/candidate/...`) | Files |
|---|---|---|
| Getting ready | `session/:sid` hub, `instructions`, `consent`, `arrangements`, `identity`, `room`, `devices`, `camera`, `microphone`, `screen`, `network`, `preflight`, `pair`, `seb`, `waiting` | `g2-prepare-a.js`, `g2-prepare-b.js`, `g2-prepare-c.js`, `g2-home.js` |
| The exam | `session/:sid/exam`: question navigator, flags, autosave with an offline queue, timer announcements, extra time; help dock with messages, problem sheet, questions, pause, extension, emergency, breaks | `g2-exam.js`, `g2-exam-help.js` |
| Finishing | `requests`, `reconnect`, `resume`, `review`, `submitting`, `receipt`, `evidence`, `done` (feedback and one-question pulse) | `g2-finish.js` |
| Concerns and privacy | `incident/:iid` (what it is based on, with a viewer for released evidence), `explain` (draft autosave, attachments, deadline, extension), `appeal`, `privacy/access-log`, `privacy/request`, `privacy/correction`, `privacy/download` | `g2-concern.js` |
| Home and account | `/candidate` (multi-exam home with progress rings), `attempt/:sid`, `notifications`, `contact-preferences`, `emergency-contact`, `session/:sid/help`, `feedback` | `g2-home.js` |
| Guides | `practice` (Kiswahili, extra-time simulation), `equipment-guide`, `framing-tool`, `setup-guide`, `tour`, `faq` | `g2-guides.js` |
| Shared | language, large print, read aloud, offline answer queue, device helpers, chat widget, preparation rail | `g2-kit.js`, `g2-candidate.js`, `g2-candidate.css` |

Size: about 18,000 lines (back-end services 4,173, routes 259, migration 315, frontend JavaScript 10,322, stylesheet 1,502, tests 1,135, scripts 355), formatted to a 100-character line width with Prettier. Of the 15,568 non-blank, non-comment lines in the JavaScript, SQL and tests, none is generated.

Back end: 24 services `PRO-G2-CAN-101` to `176` in `src/services/g2/`, routes in `src/api/routes-g2.js` (`/v1/g2/me/...` for candidates, `/v1/g2/desk/...` and `/v1/g2/officer/...` for staff actions the candidate pages depend on), migration `011_batch_g2.sql` (24 new `g2_*` tables, nothing altered).

## Things that change behaviour

1. **Pages replaced.** G2 pages at the same address as G1 pages replace them (`route(..., { replaces: true })` in `g1-core.js`). Replaced: home, session hub, instructions, consent, identity, pair, seb, waiting, exam, reconnect, done, incident, practice, help.
2. **Monitoring belongs to the exam, not a page.** Camera, heartbeat and telemetry keep running while the candidate moves between `exam`, `review`, `requests`, `help` and stop when they leave that group (`getHub` in `g2-exam.js`).
3. **Service codes.** `define.js` now accepts `PRO-G2-...` codes; `service-manifest.js` has a G2 area; `events.js` has 13 new informational events (none is a misconduct signal).
4. **Migration numbering.** The migration-orchestration test used `011_one.sql` as a made-up next migration. It now uses `012_one.sql` and `013_two.sql`.
5. **Candidate evidence viewing.** A candidate can read an item only after an officer releases it. The bytes are decrypted, the stored hash is re-checked, and each view appears in the candidate's own access log.

## Things to know before relying on it

- **Kiswahili wording is mine, not a translator's.** The API reports `reviewed: false` and the pages say so. English is the official text. Have a College translator review `PRO-G2-CAN-102`, the practice exam and the FAQ.
- **Early-finish word is a page safeguard.** `submit-confirm` checks and records it, but the existing `/v1/live/submit` route does not require it.
- **Messages and notifications arrive by polling** (every 5 to 12 seconds). Nothing is pushed.
- **Notifications are in-app only.** Contact preferences are saved, but sending email or SMS reminders is not done.
- **Attachments are stored in the database and are not virus-scanned.** Type is checked by the first bytes and size is limited to 2 MB.
- **Staff pages are not part of G2.** The desk routes for answering threads, deciding breaks, reading the trusted-person contact, deciding deadline extensions and releasing evidence exist and are tested, but their pages belong to **G3 (invigilator and supervisor desk)** and **G4 (reviewer and officer)**.
- **Class names.** G2 classes that clashed with G1 are prefixed `g2-` (`g2-cam-self`, `g2-hero`, `g2-tile`, `g2-meter`, `g2-cam-frame`, `g2-cam-video`). `.cam-self` in G1 is a fixed overlay.

## Tests and how to run them

- `npm test`: 565 tests (539 before G2 plus 26). **Eight fail, the same eight that fail on the original code you supplied** (the UI audits in `batch8-ux.test.js` and the inventory and security checks that read the G1 pages). No finding names a G2 file. One more test, the encrypted backup (`batch7-ops-support.test.js`), fails about 1 run in 6 on both trees: it asserts that random ciphertext does not contain the text `S1`. G2 added `g2-candidate.test.js` (13), `g2-incident.test.js` (2), `g2-more.test.js` (7) and `g2-frontend-wiring.test.js` (4), all passing, and updated the migration-numbering test.
- `tests/g2-frontend-wiring.test.js` fails if a G2 page calls an API address the server does not have, if a route code is not in the register, or if a G2 file uses inline styles, inline event attributes, `eval`, or stray colours.
- `scripts/g2-browser-check.sh` starts the dev server and runs two Chromium scripts (fake camera and microphone). Each PASS line is a result the script looked at. Needs `python3`, `playwright` and Chromium.
- `python3 scripts/update-register-g2.py` regenerates `docs/G2-REGISTER.md/.json` and the G2 rows of the master register (Markdown and Excel). Edit the table at the top of that script to change a status.

## Next: batch G3 (invigilator and supervisor live desk depth, 69 rows)

Start from the desk routes already in place (`/v1/g2/desk/threads`, `/desk/breaks`, `/desk/sessions/:sid/messages`, `/desk/sessions/:sid/trusted-person`) so a staff member can answer what candidates now send. Reuse `threadView` and the polling pattern from `g2-exam-help.js`.
