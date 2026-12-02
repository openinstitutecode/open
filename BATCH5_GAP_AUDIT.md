# BATCH 5 — Gap Audit

## Method
1. Unzipped `measur-proctoring-batch4.zip` (417 files; 303 JavaScript source files, 9,723 source lines by the counting rule in the handover), read the kernel (service loader, route table, scheduler, database adapter), the routes, the migrations 001-005, the Batch 4 register (282 features) and the test helpers.
2. Ran the unmodified suite first: **125 of 125 tests passed** (Node v22.22.2) — PRO-B5-QA-001.
3. Parsed `docs/BATCH5_CATALOGUE.md` (the supplied text, saved as Markdown inside the repository): **589 codes**.
4. Decided each code in this order: (a) is there a genuine Batch 4 implementation that satisfies it (mapped, status derived from the Batch 4 register, never re-implemented); (b) is it a self-contained backend capability that can be built and tested here (implemented as its own service); (c) otherwise it stays MISSING / PARTIAL / BLOCKED with the reason. Frontend, load-test, drill and external-provider codes were not claimed.
5. Built in dependency order: kernel hooks → migration 006 → service lifecycle → API governance → jobs → events → notifications → data integrity / sessions / incidents / models → tests per group → register.

## Result (589 codes)
| Status | Count |
|---|---|
| VERIFIED_COMPLETE | 205 (114 new services + 91 mapped to verified existing work or this batch's tests) |
| PARTIALLY_IMPLEMENTED | 140 (1 new service: AIM-002) |
| MISSING | 240 |
| BLOCKED_EXTERNAL_DEPENDENCY | 2 (EVD-007 malware scanner, INT-001 identity provider) |
| DUPLICATE_OR_OVERLAPPING | 2 (EVD-005 ≡ EVD-001, SES-023 ≡ B4 SES-016 + B5 JOB-018) |
| IMPLEMENTED_UNVERIFIED / PRESENT_BUT_DISCONNECTED / DEPRECATED | 0 |

Per area (V = verified, P = partial, M = missing, B = blocked, D = duplicate): SVC 18V · API 21V 1P · DB 9V 12P 3M · JOB 22V · EVT 18V · SES 17V 6P 1D · AUT 7V 12P 5M · EVD 16V 9P 1M 1B 1D · MED 2V 18P 8M · AIM 13V 11P 4M · INC 17V 6P 3M · NOT 14V 4P 2M · INT 6V 13P 2M 1B · SEC 8V 15P 7M · OBS 7V 13P 4M · PERF 1V 5P 14M · DEP 1V 4P 15M · QA 6V 8P 18M · OPS 2V 3P 5M · UI-CAN/INV/ADM/REV/SUP 129 M · UX 20 M.

**New services: 115** (114 complete, 1 partial) — exactly one `PRO-B5-*` service module per code, each with a registered route or middleware/trigger/scheduler entry point and at least one test that names it (enforced by `tests/batch5-register.test.js`). **Mapped to existing Batch 4 implementations: 185** codes (the status shown depends on how green the Batch 4 code is).

## Genuine gaps found in Batch 4 (now closed)
- No durable job queue, retries, leases, dead letters or replay control (JOB group). Batch 4 jobs were in-memory intervals that lost work on restart.
- No internal event bus; state changes and notifications were written independently of their publication.
- Session state could be changed to any value by any code or SQL user; now enforced by a database trigger (SES-001).
- No readiness/liveness split, no startup configuration gate, no drain on shutdown, no dependency-timeout or optional-provider circuit.
- No correlation id, trace context, idempotency key, API versioning/deprecation, pagination rules or CORS allow-list.
- Retention ran as a bare interval; now a scheduled, replay-controlled job.

## Defects found by the new tests (fixed)
1. **Shutdown hook never registered** — the job worker registered its lease-release hook with a service that loads after it (alphabetical load order); a graceful shutdown would have left jobs leased until expiry. Hooks now live on the context (`registerCleanup`).
2. **Event consumers missed early events** — a consumer's subscription row was created lazily by the first dispatch pass, so an event published before it was never delivered to it (e.g. the first submission after boot). `publish` now ensures consumers first.
3. **Deployment history ties** — two model deployments in the same millisecond sorted randomly, which could make a rollback pick the wrong row. Time-ordered ids fixed it.
4. **Query validation before authentication** leaked request shapes to anonymous callers (caught by the Batch 4 security test). Path syntax is checked first; declared query rules only after authentication.
5. Manifest check found the `SCR` service area belonged to no unit.

## Not done (and why)
- **All 129 UI pages and 20 UX codes**: no page was built; the Batch 4 consoles were not audited against each code.
- **Performance/capacity (PERF)**: no load, soak or media test was run; no concurrency figure is claimed.
- **Deployment/DR drills, PostgreSQL**: no PostgreSQL in this environment — the PostgreSQL branch of migration 006's trigger, `poolStats`, index/drift catalog queries and `pg_database_size` were not executed.
- **External**: malware scanning, identity provider, TURN/media providers, SMS/e-mail providers (a fake provider was used in tests).
- Media, on-device AI and SEB behaviour remain as in Batch 4 (black box, see `LIMITATIONS.md`).
