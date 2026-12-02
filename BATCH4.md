# Batch 4

**Result:** 282 features: 208 ✅ built and tested, 72 ⬛ built but not testable here (reason in each row), 2 🟨 open (QA-009 external penetration test, QA-010 PostgreSQL restore drill). Tests: 125 unit/integration + 5 real-browser tests, all passing at packaging time.

## Colours (REGISTER.md / REGISTER.html)
✅ built and tested · ⬛ **black box**: fully built, but could not be tested because of an environment limit; the row says exactly what was missing · 🟨 open.

## New
- Browser pages: candidate shell (notice → identity photo → equipment check → exam, timer, warnings, autosave, snapshots, offline replay, lockdown guard, receipt), invigilator console (board, identity review, messages, lock/resume, live feeds), admin console (policy editor with dry-run preview, templates, costs, operations, authenticator enrolment), phone companion with QR pairing, placement diagram and ownership confirmation.
- Sign-in with the portal's RS256/ES256 tokens (OIDC discovery/JWKS), TOTP MFA, e-mail/SMS/pager/help-desk delivery, portal pull-sync, submission hand-off endpoints, request/response schemas, TLS, key custody providers, evidence backup/restore, signed deletion certificates, calibration proposals, QR encoder, reference portal, six documents and a handover checklist.
- Real defects in batch 3 found by running it in a browser and fixed (see LIMITATIONS.md).

## Run
`npm test` · `npm run test:e2e` · `npm run portal:reference` · see README.md and docs/.
