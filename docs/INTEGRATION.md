# Integrating the proctoring service with the MEASUR portal

Everything here is exercised end to end by `portal-reference/server.js` (a runnable stand-in for the portal) and `tests/batch4-integration.test.js`. **It has not been run against the real MEASUR portal.** Treat the field names below as the contract to implement; the machine-readable version is `GET /v1/integration/contract` (OpenAPI 3, with request and response schemas for the portal-facing routes).

## 1. Identity and sign-in
The proctoring service never stores passwords. Your portal signs users in and sends them to the pages below with a short-lived token in the URL fragment: `/app/candidate.html?exam=<examId>#token=<jwt>`, `/app/invigilator.html?exam=<examId>#token=<jwt>`, `/app/admin.html#token=<jwt>`. The page moves the token into `sessionStorage` and removes it from the address bar.

Token requirements (JWT):
| Claim | Meaning |
|---|---|
| `alg` | `RS256` or `ES256` (recommended; verified against your JWKS) or `HS256` (shared secret `PROCTOR_JWT_SECRET`; switch off with `PROCTOR_JWT_ALLOW_HS256=0`) |
| `sub` | user reference (opaque) |
| `inst` | institution id, must equal `PROCTOR_INSTITUTION_ID` |
| `role` | one of `candidate, invigilator, supervisor, exam_officer, reviewer, admin, service` (claim name configurable: `PROCTOR_ROLE_CLAIM`) |
| `student_ref` | candidates only: the opaque student reference used in the roster |
| `amr` | must contain `mfa` for privileged roles (`PROCTOR_MFA_ROLES`) |
| `exp`, `iat`, `iss`, `aud` | checked; `iss`/`aud` enforced when `PROCTOR_JWT_ISSUER` / `PROCTOR_JWT_AUDIENCE` are set |

Set `PROCTOR_OIDC_ISSUER` (discovery) or `PROCTOR_JWKS_URL`. Keys are refreshed every 10 minutes; if a refresh fails the old keys keep working and an operational alert is raised.

**MFA.** Either the portal asserts `amr: ["mfa"]`, or use ours: staff enrol an authenticator app at `/app/admin.html` (Security tab); your login can verify a code with `POST /v1/mfa/verify {userRef, code}` (service role); standalone deployments can exchange a code for an MFA token with `POST /v1/mfa/upgrade` (needs HS256).

## 2. Exams and rosters
Two ways; use either or both (same validated code path).

**Push** (portal → proctoring), service token with role `service`:
- `POST /v1/sync/exams` body `{examId, title, opensAt, closesAt, durationMinutes, profile, questionRefs[], attemptLimit?, departmentRef?, courseRef?}`. `profile` is one of `low_stakes_quiz, continuous_assessment, practical, high_stakes`.
- `POST /v1/sync/exams/:examId/roster` body `{entries:[{studentRef, enrolmentStatus?}]}` (replaces the roster). Only opaque references: no names, e-mails or phone numbers.

**Pull** (proctoring → portal): set `PROCTOR_PORTAL_API_URL`. Every 5 minutes (and on `POST /v1/admin/portal-pull`) the service calls
- `GET {base}/exams?since=<cursor>` → `{exams:[<same shape as push>], nextCursor}`
- `GET {base}/exams/:examId/roster` → `{entries:[...]}`
Requests carry `x-proctor-signature: t=<ms>,v1=<hmac-sha256-hex>` over `<t>.<path-and-query-after-base>` using `PROCTOR_WEBHOOK_SECRET`. Reject stale (>5 min) or wrong signatures.

## 3. Outbound events (proctoring → portal)
`PROCTOR_PORTAL_WEBHOOK_URL` receives signed POSTs (same signature scheme, signed over the raw body), retried with backoff, idempotent on `id`. Types include `session_created`, `session_started`, `session_submitted`, `session_closed`, `session_locked`, `session_terminated`, `submission.accepted`, `incident.outcome`, `notification`, `support_ticket`, `ops_alert` (read `tests/` and `GET /v1/integration/contract` for payload fields). Verify the signature, de-duplicate on `id`, answer 2xx.

## 4. Getting the answers (exam-engine hand-off)
The candidate page autosaves each answer revision to `PUT /v1/live/answers`. On submission the service sends `submission.accepted {sessionId, receiptCode, answersHash, answerCount}`. Your exam engine then calls
`GET /v1/sessions/:id/submission` (service token) → `{answers:[{questionRef, revision, answer}], answersHash, receiptCode, hashMatchesReceipt}` and re-computes `sha256` over the canonical JSON of the answers to confirm it equals `answersHash` (see `portal-reference/server.js`, `submission.accepted` handler). `GET /v1/exams/:examId/submissions?since=<iso>` lists them in bulk.

**Question content.** The service stores only question references. Either let the candidate page show a textarea per `questionRef` (standalone mode) or have your portal render the questions itself and post answers to the same `PUT /v1/live/answers` endpoint with the session token. A production portal would embed the proctoring shell and render content inside it; that embedding was not built or tested here.

## 5. Contact details for notices
Notices and verification codes are sent by e-mail/SMS when `PROCTOR_SMTP_URL`/`PROCTOR_SMS_URL` and `PROCTOR_PORTAL_CONTACT_URL` (e.g. `https://portal/api/contacts/{ref}`) are set. The service asks the portal for the contact **per message**, signed (`x-proctor-signature` over `<t>.<studentRef>`), uses it once and does not store it. Reply `{email?, phone?}`.

## 6. What the portal must display or act on
- Review priority is advisory; **only humans decide** (the case workflow enforces separation of duties).
- Notices that tell candidates what is collected are served by the service (`/v1/sessions/:id/notice`); your portal must not hide them.

## 7. Batch 7 additions (portal side)

- **Launch tickets.** `POST /v1/integration/launch-tickets` `{ examId, studentRef, returnUrl? }` (service token, `portal.sync`) returns a one-time ticket valid for 2 minutes and a launch URL carrying it in the fragment. The candidate's browser posts it to `POST /v1/launch/redeem` and receives a one-hour candidate token. `returnUrl` must be on a trusted origin.
- **Identity sync.** `POST /v1/integration/identities` `{ entries: [{ studentRef, status: active|withdrawn|suspended|graduated, locale?, displayRef? }] }`, up to 5000 per call. Only these fields are kept (no names, no e-mail). A withdrawn or suspended candidate with a live session is reported in the reply and raised as an operations alert; nothing is closed automatically.
- **Schedule ingestion.** `POST /v1/integration/schedule` `{ exams: [...], dryRun }`, dry run by default. Timing or profile changes to an exam with live sessions are refused for that exam.
- **Eligibility and policy (assumed endpoints).** When the portal API is configured the proctoring service calls `GET /v1/exams/:examId/eligibility/:studentRef` and expects `{ eligible: boolean, reasons?: string[] }`, and `GET /v1/exams/:examId/proctoring-policy` expecting `{ profile?, extraMinutes?, instructions? }`. Requests carry `x-proctor-signature: t=<ms>,v1=<hmac>` over `<t>.<path>`. Anything but an explicit boolean `eligible` is treated as an error.
- **Outcomes and receipts.** Every finished session queues `session.outcome` (idempotency key `session.outcome:<sessionId>`) with outcome, times and receipt code only. `GET /v1/integration/receipts/:code` confirms a receipt without answers; `POST /v1/integration/receipts/:code/ack` `{ portalRef }` records the portal's own reference and cannot be re-pointed. Case outcomes are released separately (`incident.released`) after the appeal window and any appeal.
- **Webhook replay.** A byte-identical signed webhook inside 10 minutes is answered `200 { duplicate: true }` and not processed again.
- **Contract versions.** Schemas are registered per name and version; removing a field, changing a type or making an optional field required is a breaking change and needs a new version number.
- **OIDC sign-in.** `POST /v1/auth/oidc/login` returns the provider redirect URL (authorization code + PKCE); `POST /v1/auth/oidc/callback` `{ state, code }` validates the ID token (signature, issuer, audience, expiry, nonce) and returns a one-hour token with the mapped role. Unmapped roles become `candidate`, never a staff role, and `service` can never be granted through sign-in.
