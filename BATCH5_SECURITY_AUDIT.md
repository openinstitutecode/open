# BATCH 5 — Security Audit

Scope: the code added or changed in Batch 5. This is an engineering review with automated tests, **not** a penetration test, certification or legal-compliance opinion. Kenyan data-protection obligations (including biometric data) were not independently assessed in this batch; nothing here claims compliance.

## Controls added and how each was tested
| Area | Control | Evidence |
|---|---|---|
| Access control | every new admin route needs a declared permission; the permission registry fails if a route names a permission no role holds (`problems: 0` for all 342 routes) | `batch5-api` (registry), `batch5-governance` sweep: all 70+ new JWT routes refuse missing credentials and a candidate token |
| Separation of duties | model approval ≠ registrar; threshold approval ≠ proposer; irreversible job replay needs a second approver; conflict declarations immutable and blocking | `batch5-governance`, `batch5-jobs` |
| Privileged-action audit | replay, approvals, clearance changes, kill switch, ownership, deprecations, reopening, reconciliation are written to the tamper-evident audit chain | tests assert audit rows |
| Information leakage | 5xx responses carry no message/details; 4xx details scrubbed of secret-named keys; notifications drop forbidden variables and mask e-mail, phone, tokens; event payloads carry ids, not error text; slow-query statistics keep statement shape only | `batch5-api`, `batch5-notifications`, `batch5-jobs`, `batch5-data` |
| Input hardening | path-parameter alphabet, typed/bounded query parameters (after authentication), JSON depth/size/width limits, upload content type and count/size ceilings | `batch5-api` |
| Abuse | route/address and identity rate limits, repeated-failure detection, request timeout, concurrency pools, queue and drain backpressure | `batch5-api`, `batch5-svc`, `batch5-jobs` |
| Replay/duplicates | `Idempotency-Key` scoped per caller; event inbox dedupe; notification dedupe; job side-effect ledger | `batch5-api`, `batch5-events`, `batch5-notifications`, `batch5-jobs` |
| CORS | exact allow-list, no wildcard, no credentials | `batch5-api` |
| Integrity | database trigger prevents illegal session states from any code path | `batch5-governance` |
| Configuration | startup refuses invalid ranges and, in production, placeholder/low-entropy secrets, localhost URLs, disabled HTTPS or PIA | `batch5-svc` |

## Findings and residual risks
| # | Finding | Severity | Status |
|---|---|---|---|
| 1 | Validation ran before authentication and revealed request shapes (found by the Batch 4 pentest test) | Low | Fixed |
| 2 | Event consumer missed early events (integrity of notifications) | Medium | Fixed |
| 3 | Per-process state (rate limits, circuits) is not shared across instances | Medium | Open — use `PROCTOR_SHARED_RATE_LIMITS=1` for the Batch 4 limiter; the new limiters/circuits are per process |
| 4 | Service ownership starts `UNASSIGNED`; escalation contacts must be set by an administrator | Low | Open (reported by SVC-018) |
| 5 | Notifications to candidates depend on the portal contact lookup and configured SMTP/SMS; with none configured they fail visibly (`no_channel`) rather than silently | Info | By design |
| 6 | No malware scanning of uploads; no quarantine workflow | Medium | Open — BLOCKED_EXTERNAL_DEPENDENCY (EVD-007/008) |
| 7 | JWT revocation, secret rotation, short-lived service credentials, step-up per action, account-enumeration review, emergency-access governance | Medium | Not built (AUT-004/008/015/016/023, SEC-027) |
| 8 | No dependency scanner run (the project has no third-party runtime dependencies besides `pg`) | Low | Not done |
| 9 | PostgreSQL code paths of Batch 5 (trigger function, catalog queries) not executed here | Medium | Open — run `npm run test:pg` and the smoke steps in the deployment runbook |
| 10 | The session-state trigger rejects any transition not in the rules table; a future flow needing one must add a migration | Info | Documented |
| 11 | `tests/batch3-governance-qa.test.js` samples every 8th route instead of every 6th (see test report) — the new routes are covered by their own sweep | Info | Documented |

## Data handling
No biometric data, recordings or secrets were added to logs, events or notifications; test data is synthetic. New tables hold references and counters, not content (notification bodies are redacted text; decisions hold the reviewer's rationale as Batch 4 already does).
