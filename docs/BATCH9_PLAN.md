# Batch 9 plan (generated from the Batch 8 register)

Read this instead of exploring the repository. Conventions are unchanged: one service per feature in `src/services/b9/` named `PRO-B9-<AREA>-<NNN>.<slug>.js` using `defineService` (copy any file in `src/services/b8`); add `B9-<AREA>` to the unit list in `src/lib/service-manifest.js`, allow `B9-` in `src/kernel/define.js`, add migration `010_batch9.sql` with its `.down.sql`, add routes in `src/api/routes-b9.js`, and a test per feature named `(PRO-B9-…)`. Status `ui_untested` (BLUE) is for a back end with a page that was not opened in a browser.

Before writing code run `npm test` and read `BATCH8_HANDOVER.md`. Remaining after Batch 8: 10 catalogue rows.

## Not built / CAN (5)
- UI-CAN-012 Secondary-camera pairing
- UI-CAN-013 Secondary-camera preview
- UI-CAN-014 SEB verification page
- UI-CAN-022 Emergency interruption workflow
- UI-CAN-024 Session resumption confirmation

## Partial / AUT (1)
- AUT-004 Token revocation strategy

## Partial / DB (1)
- DB-020 Database failure recovery

## Partial / EVD (1)
- EVD-019 Evidence redaction

## Partial / QA (1)
- QA-003 Unit-test expansion

## Partial / SEC (1)
- SEC-004 CSRF assessment
