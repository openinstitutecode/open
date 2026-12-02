# Batch 6 feature register

Legend: 🟩 GREEN built and verified by a passing test · ⬛ BLACK fully built, but part of it could not be exercised in this environment (see the limitation) · 🟨 YELLOW partial or unverified · ⬜ BLANK not built.

**Built in Batch 6: 105** (🟩 94, ⬛ 11, 🟨 0). Whole catalogue (589 rows): 🟩 299 · ⬛ 11 · 🟨 128 · ⬜ 151.

## Built in Batch 6

| | Code | Feature | Service | Where it runs | Tests |
|---|---|---|---|---|---|
| 🟩 | DB-008 | Optimistic concurrency controls | `b6Occ` | PUT /v1/admin/services/:id/ownership; GET /v1/admin/b6/versions/:entity/:id | db-auth |
| ⬛ | DB-009 | Query timeout enforcement | `b6QueryTimeout` | GET /v1/admin/b6/query-timeouts | db-auth |
| 🟩 | DB-021 | Read/write access separation | `b6ReadWriteSeparation` | POST /v1/admin/b6/readonly-query | db-auth |
| 🟩 | AUT-008 | Account enumeration protection | `b6EnumProtection` | GET /v1/admin/b6/enumeration-signals | db-auth |
| 🟩 | AUT-015 | Short-lived service credentials | `b6ServiceCredentials` | POST /v1/admin/b6/service-credentials; GET /v1/admin/b6/service-credentials | db-auth |
| 🟩 | AUT-016 | Secret rotation support | `b6SecretRotation` | GET /v1/admin/b6/secret-rotations; POST /v1/admin/b6/secret-rotations/:name/stage | db-auth |
| 🟩 | AUT-018 | Safe logout and invalidation | `b6TokenRevocation` | POST /v1/auth/logout; POST /v1/admin/b6/force-logout | db-auth |
| 🟩 | AUT-023 | Emergency access governance | `b6BreakGlass` | POST /v1/admin/b6/break-glass; POST /v1/admin/b6/break-glass/:id/decision | db-auth |
| 🟩 | AUT-024 | Authentication anomaly monitoring | `b6AuthAnomalies` | GET /v1/admin/b6/auth-anomalies | db-auth |
| 🟩 | EVD-008 | Quarantine workflow | `b6Quarantine` | GET /v1/admin/b6/quarantine; POST /v1/admin/b6/quarantine/:evidenceId/decision | evidence-media |
| 🟩 | EVD-014 | Evidence key rotation | `b6EvidenceKeyRotation` | POST /v1/admin/b6/evidence-keys/rotate; GET /v1/admin/b6/evidence-keys/rotations | evidence-media |
| 🟩 | EVD-017 | Temporary download authorization | `b6DownloadTickets` | POST /v1/evidence/:id/download-ticket; POST /v1/evidence-downloads/redeem | evidence-media |
| 🟩 | MED-005 | Media connection health | `b6MediaHealth` | POST /v1/live/media-stats; GET /v1/sessions/:id/media-health | evidence-media |
| 🟩 | MED-006 | Stream teardown | `b6StreamTeardown` | (session closure) | evidence-media |
| 🟩 | MED-007 | Reconnection backoff | `b6ReconnectBackoff` | POST /v1/live/media/:kind/open; POST /v1/live/media/:kind/connected | evidence-media |
| 🟩 | MED-010 | Packet-loss monitoring | `b6PacketLoss` |  | evidence-media |
| 🟩 | MED-011 | Jitter monitoring | `b6Jitter` |  | evidence-media |
| 🟩 | MED-017 | Microphone permission recovery | `b6MicRecovery` | POST /v1/live/microphone/recovery; POST /v1/live/microphone/recovery/:id/confirm | evidence-media |
| 🟩 | MED-024 | Media capacity monitoring | `b6MediaCapacity` | POST /v1/live/media/:kind/open; GET /v1/admin/b6/media/capacity | evidence-media |
| 🟩 | MED-027 | Abandoned stream cleanup | `b6AbandonedStreams` | POST /v1/admin/b6/media/cleanup | evidence-media |
| ⬛ | AIM-011 | CPU/GPU resource monitoring | `b6ResourceMonitor` | GET /v1/admin/b6/resources | models-cases-notices |
| 🟩 | AIM-012 | Inference latency metrics | `b6InferenceMetrics` | GET /v1/admin/b6/ai/inference | models-cases-notices |
| 🟩 | AIM-015 | Model drift monitoring | `b6ModelDrift` | POST /v1/admin/b6/ai/drift/baseline; POST /v1/admin/b6/ai/drift/check | models-cases-notices |
| 🟩 | AIM-019 | Dataset access governance | `b6DatasetGovernance` | POST /v1/admin/b6/datasets; GET /v1/admin/b6/datasets | models-cases-notices |
| 🟩 | INC-005 | Evidence completeness validation | `b6EvidenceCompleteness` | GET /v1/incidents/:id/evidence-completeness | models-cases-notices |
| 🟩 | INC-019 | Duplicate appeal detection | `b6AppealDuplicates` | GET /v1/incidents/:id/appeal-history | models-cases-notices |
| 🟩 | INC-023 | Reviewer disagreement analytics | `b6ReviewerDisagreement` | GET /v1/admin/b6/reviewer-disagreement | models-cases-notices |
| 🟩 | NOT-012 | Technical interruption notices | `b6InterruptionNotices` | (interruption opened) | models-cases-notices |
| 🟩 | NOT-013 | Invigilator assignment notices | `b6AssignmentNotices` | (invigilator assignment) | models-cases-notices |
| 🟩 | NOT-014 | Appeal status notices | `b6AppealNotices` | (appeal submission and decision) | models-cases-notices |
| 🟩 | NOT-019 | Notification cost monitoring | `b6NotificationCosts` | GET /v1/admin/b6/notification-costs; PUT /v1/admin/b6/notification-budgets/:channel | models-cases-notices |
| 🟩 | INT-019 | Environment separation | `b6EnvSeparation` | POST /v1/admin/b6/environments/declare; GET /v1/admin/b6/environments/check | models-cases-notices |
| 🟩 | INT-020 | Integration credential rotation | `b6IntegrationRotation` | POST /v1/admin/b6/integration-rotation/self-test | db-auth |
| 🟩 | SEC-003 | Cross-site scripting protection | `b6XssScan` | POST /v1/admin/b6/scans/xss | security-obs |
| 🟩 | SEC-005 | SSRF protection | `b6Ssrf` |  | security-obs |
| 🟩 | SEC-006 | Safe redirect validation | `b6SafeRedirect` |  | security-obs |
| 🟩 | SEC-007 | Path traversal protection | `b6PathGuard` |  | security-obs |
| 🟩 | SEC-008 | Unsafe deserialization protection | `b6SafeParse` | POST /v1/admin/b6/qa/unsafe-input-check | security-obs |
| 🟩 | SEC-009 | Secret leakage detection | `b6SecretScan` | POST /v1/admin/b6/scans/secrets | security-obs |
| 🟩 | SEC-017 | Dependency vulnerability scanning | `b6DependencyScan` | POST /v1/admin/b6/advisories; POST /v1/admin/b6/dependency-scan | security-obs |
| 🟩 | SEC-020 | Backup access controls | `b6BackupAccess` | POST /v1/admin/b6/backup-grants; POST /v1/admin/b6/backup-access/authorize | security-obs |
| 🟩 | SEC-021 | Evidence access abuse detection | `b6EvidenceAbuse` | GET /v1/admin/b6/evidence-abuse; POST /v1/admin/b6/evidence-abuse/scan | security-obs |
| 🟩 | SEC-026 | Environment isolation | `b6TestDataIsolation` | POST /v1/admin/b6/scans/test-data | security-obs |
| 🟩 | SEC-027 | Administrative step-up authentication | `b6StepUp` | POST /v1/admin/b6/step-up | db-auth |
| 🟩 | OBS-002 | Correlation-aware logs | `b6Logs` | GET /v1/admin/b6/logs | security-obs |
| 🟩 | OBS-005 | API latency monitoring | `b6ApiLatency` | GET /v1/admin/b6/latency | security-obs |
| 🟩 | OBS-009 | Media health monitoring | `b6MediaMonitoring` | GET /v1/admin/b6/media/health | security-obs |
| 🟩 | OBS-010 | AI inference monitoring | `b6AiMonitoring` | GET /v1/admin/b6/ai/monitoring | security-obs |
| 🟩 | OBS-022 | Safe diagnostic export | `b6DiagnosticExport` | GET /v1/admin/b6/diagnostics | security-obs |
| 🟩 | OBS-023 | Maintenance status monitoring | `b6MaintenanceStatus` | GET /v1/status | security-obs |
| ⬛ | PERF-002 | Database connection sizing | `b6ConnectionSizing` |  | perf-qa |
| 🟩 | PERF-005 | CPU and memory profiling | `b6Profiler` |  | perf-qa |
| 🟩 | PERF-006 | Evidence upload throughput testing | `b6UploadThroughput` |  | perf-qa |
| ⬛ | PERF-007 | Media relay load testing | `b6MediaLoad` |  | perf-qa |
| 🟩 | PERF-008 | AI inference capacity testing | `b6AiIntakeCapacity` |  | perf-qa |
| 🟩 | PERF-009 | Invigilator dashboard load testing | `b6DashboardLoad` |  | perf-qa |
| ⬛ | PERF-010 | Database index performance testing | `b6IndexPerformance` |  | perf-qa |
| 🟩 | PERF-011 | Bounded memory verification | `b6BoundedMemory` |  | perf-qa |
| ⬛ | PERF-012 | Connection leak testing | `b6ConnectionLeak` |  | perf-qa |
| 🟩 | PERF-013 | Stateless service scaling | `b6StatelessScaling` |  | perf-qa |
| 🟩 | PERF-014 | Shared-state consistency testing | `b6SharedState` |  | perf-qa |
| 🟩 | PERF-015 | Cache correctness testing | `b6CacheCorrectness` |  | perf-qa |
| 🟩 | PERF-016 | Load shedding | `b6LoadShedding` | GET /v1/admin/b6/load-shedding | security-obs |
| 🟩 | PERF-019 | Failure-under-load testing | `b6FailureUnderLoad` |  | perf-qa |
| 🟩 | PERF-020 | Capacity report generation | `b6CapacityReport` | GET /v1/admin/b6/perf/report | perf-qa |
| 🟩 | DEP-001 | Reproducible build pipeline | `b6ReproducibleBuild` | POST /v1/admin/b6/build-manifests; GET /v1/admin/b6/build-manifests/:id/verify | release-recovery |
| 🟩 | DEP-002 | Lockfile verification | `b6Lockfile` |  | release-recovery |
| 🟩 | DEP-004 | Container security hardening | `b6ContainerHardening` |  | release-recovery |
| 🟩 | DEP-005 | CI quality gates | `b6CiGates` | POST /v1/admin/b6/ci/run; POST /v1/admin/b6/ci/report | release-recovery |
| 🟩 | DEP-006 | Deployment smoke tests | `b6SmokeTests` | POST /v1/admin/b6/smoke-test | release-recovery |
| ⬛ | DEP-007 | Database migration orchestration | `b6MigrationRelease` | GET /v1/admin/b6/migrations/plan; POST /v1/admin/b6/migrations/apply | release-recovery |
| 🟩 | DEP-010 | Feature-flag rollout | `b6Flags` | GET /v1/admin/b6/flags; PUT /v1/admin/b6/flags/:name | release-recovery |
| 🟩 | DEP-011 | Secret injection | `b6SecretInjection` | GET /v1/admin/b6/secrets/report | release-recovery |
| 🟩 | DEP-012 | TLS certificate monitoring | `b6TlsMonitor` | POST /v1/admin/b6/tls/check; GET /v1/admin/b6/tls/history | release-recovery |
| 🟩 | DEP-014 | Recovery-point objective definition | `b6Rpo` | GET /v1/admin/b6/objectives; PUT /v1/admin/b6/objectives/rpo | release-recovery |
| 🟩 | DEP-015 | Recovery-time objective definition | `b6Rto` | GET /v1/admin/b6/objectives; PUT /v1/admin/b6/objectives/rto | release-recovery |
| 🟩 | DEP-017 | Storage-provider recovery | `b6StorageRecovery` |  | release-recovery |
| 🟩 | DEP-018 | Database outage recovery | `b6DbOutageRecovery` | (database wrapper at start-up) | release-recovery |
| 🟩 | DEP-019 | Post-recovery reconciliation | `b6PostRecovery` | POST /v1/admin/b6/recovery/post-recovery | release-recovery |
| 🟩 | DEP-020 | Disaster recovery drills | `b6RecoveryDrills` | POST /v1/admin/b6/recovery/drills/run | release-recovery |
| 🟩 | QA-007 | Duplicate submission tests | `b6QaDuplicateSubmission` | GET /v1/admin/b6/qa/verify/submissions | perf-qa |
| 🟩 | QA-008 | Evidence integrity tests | `b6QaEvidenceIntegrity` |  | perf-qa |
| 🟩 | QA-009 | Retention and deletion tests | `b6QaRetention` | GET /v1/admin/b6/qa/verify/retention | perf-qa |
| 🟩 | QA-010 | Incident workflow tests | `b6QaIncidentWorkflow` | GET /v1/admin/b6/qa/verify/incidents | perf-qa |
| 🟩 | QA-011 | Appeal workflow tests | `b6QaAppealWorkflow` | GET /v1/admin/b6/qa/verify/appeals | perf-qa |
| 🟩 | QA-015 | Media interruption tests | `b6QaMediaInterruption` |  | perf-qa |
| 🟩 | QA-016 | AI outage tests | `b6QaAiOutage` |  | perf-qa |
| 🟩 | QA-017 | Integration outage tests | `b6QaIntegrationOutage` |  | perf-qa |
| ⬛ | QA-018 | Database recovery tests | `b6QaDatabaseRecovery` |  | perf-qa |
| ⬛ | QA-019 | Browser workflow tests | `b6QaBrowserWorkflow` |  | perf-qa |
| ⬛ | QA-020 | Accessibility tests | `b6QaAccessibility` | POST /v1/admin/b6/qa/accessibility | perf-qa |
| ⬛ | QA-021 | Browser compatibility tests | `b6QaBrowserMatrix` |  | perf-qa |
| 🟩 | QA-023 | Load and soak tests | `b6QaLoadSoak` |  | perf-qa |
| 🟩 | QA-024 | Backup restoration tests | `b6BackupRestoreTest` |  | release-recovery |
| 🟩 | QA-026 | Security regression tests | `b6QaSecurityRegression` |  | perf-qa |
| 🟩 | QA-027 | Dependency scanning | `b6QaDependencyWorkflow` | GET /v1/admin/b6/dependency-findings; POST /v1/admin/b6/dependency-findings/:id/triage | security-obs |
| 🟩 | QA-028 | Test environment data isolation | `b6QaTestData` | POST /v1/admin/b6/qa/fixture-sample | security-obs |
| 🟩 | QA-032 | Test failure classification | `b6QaFailureClassification` | POST /v1/admin/b6/qa/classify-failures | perf-qa |
| 🟩 | UX-018 | Client-secret prevention | `b6ClientSecrets` | POST /v1/admin/b6/scans/client-secrets | security-obs |
| 🟩 | UX-019 | Route-permission consistency | `b6RouteConsistency` | POST /v1/admin/b6/scans/route-permissions | security-obs |
| 🟩 | OPS-003 | Service outage communication | `b6Notices` | POST /v1/admin/b6/notices; POST /v1/admin/b6/notices/:id/publish | release-recovery |
| 🟩 | OPS-007 | Operational maintenance records | `b6Maintenance` | POST /v1/admin/b6/maintenance; GET /v1/admin/b6/maintenance | security-obs |
| 🟩 | OPS-008 | Recovery drill history | `b6DrillHistory` | POST /v1/admin/b6/recovery/drills; POST /v1/admin/b6/recovery/drills/:id/steps | release-recovery |
| 🟩 | OPS-009 | Capacity planning records | `b6CapacityRecords` | POST /v1/admin/b6/capacity-records; GET /v1/admin/b6/capacity-records | release-recovery |
| 🟩 | OPS-010 | Residual risk register | `b6RiskRegister` | POST /v1/admin/b6/risks; PATCH /v1/admin/b6/risks/:id | release-recovery |

## ⬛ Black: what was not exercised

- **DB-009 Query timeout enforcement** — The caller-side deadline (work is abandoned and recorded) is tested on SQLite. The PostgreSQL path that also sets SET LOCAL statement_timeout so the server cancels the statement was NOT run against a PostgreSQL server.
- **AIM-011 CPU/GPU resource monitoring** — CPU, memory and event-loop sampling is tested. GPU figures come from the nvidia-smi command and were NOT run on a machine with a GPU; without one the service reports gpu: null rather than a value.
- **PERF-002 Database connection sizing** — The arithmetic and the representative-query timing are tested on an in-memory SQLite database. The query times that drive the recommendation were NOT measured against PostgreSQL, so the pool size printed for a real deployment is a method, not a measurement, until run with DATABASE_URL.
- **PERF-007 Media relay load testing** — This drives the signalling plane (rooms, viewers, offer/answer/ICE messages, capacity admission) at N rooms. It does NOT move media: concurrent video/audio streams through a real TURN/SFU relay were never generated, so no relay capacity figure exists and none is claimed.
- **PERF-010 Database index performance testing** — Measured on SQLite with representative row counts: it proves an index is used and how much it saves there. PostgreSQL planner behaviour and absolute timings on production hardware were NOT measured.
- **PERF-012 Connection leak testing** — Leak behaviour of the transaction wrapper, media rooms and viewers is tested on SQLite. The PostgreSQL pool (idle/total/waiting counts after failing transactions) was NOT observed against a real server, where an unreleased client would show.
- **DEP-007 Database migration orchestration** — Plan, preflight gating, ordering, recording and rollback are tested on SQLite. The PostgreSQL advisory lock that stops two operators migrating at once was NOT run against a PostgreSQL server.
- **QA-018 Database recovery tests** — The outage-handling behaviour and the post-recovery checklist are exercised on SQLite. A real PostgreSQL failover/restore (pg_dump, point-in-time recovery, connection pool replacement) was NOT performed; that needs a PostgreSQL deployment and is run by people and recorded in the drill history.
- **QA-019 Browser workflow tests** — The runner (discovery of tests/e2e specs, Playwright availability check, execution, parsing, recording) is tested. The specs themselves, and therefore the candidate and invigilator workflows in a real browser, were NOT executed: this environment has no browser and Playwright is not installed.
- **QA-020 Accessibility tests** — Structural checks on the HTML source (language, labels, names, alt text, landmarks, live regions, heading order, focus styles). NOT run: assistive technology (screen reader, switch, magnifier), keyboard traversal in a real browser, rendered colour contrast.
- **QA-021 Browser compatibility tests** — The server-side capability rules are tested against the capability reports each browser family is DOCUMENTED to produce. No real Chrome, Firefox, Safari, Android or iOS device was driven; reports from real devices (run public/proctor-probe.js there) must be added to the matrix before a browser is declared supported.
