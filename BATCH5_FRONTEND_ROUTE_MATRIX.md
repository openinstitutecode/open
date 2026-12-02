# BATCH 5 — Frontend Route Matrix

**No frontend page was built in Batch 5.** All 129 `PRO-B5-UI-*` codes and 20 `PRO-B5-UX-*` codes are `MISSING` in the register. The existing Batch 4 consoles (`public/app/candidate.html`, `invigilator.html`, `admin.html`, `pair.html`, plus `public/*.js` clients) were not audited line by line against these codes, so no UI code is claimed as mapped.

The table lists, for the pages whose data is now available, the **backend endpoints a page would call** (all tested; see `BATCH5_API_CONTRACTS.md`). A page is the next batch's work.

| UI code | Page | Backend now available | Needed role |
|---|---|---|---|
| ADM-001 | Proctoring service overview | `GET /readyz`, `GET /v1/admin/services`, `GET /v1/admin/services/consistency` | ops.manage |
| ADM-002 | Dependency health dashboard | `GET /v1/admin/dependencies`, `GET /v1/admin/optional-dependencies` | ops.manage |
| ADM-026 | Background job dashboard | `GET /v1/admin/jobs` (paged, filter), `/jobs/:jid`, `/jobs/capacity`, `/jobs/stuck`, `GET/PUT /v1/admin/job-schedules` | jobs.manage |
| ADM-027 | Dead-letter console | `GET /v1/admin/jobs/dead-letter`, `POST /jobs/:jid/replay`, `POST /job-replays/:rid/approve`, `GET /events/dead`, `POST /events/:eid/replay` | jobs.replay, events.replay |
| ADM-028 | AI model registry | `GET/POST /v1/admin/models`, `POST /models/:mid/decision`, `POST /model-workflows/:wf/deploy|rollback`, `GET /model-pins` | models.manage / models.approve |
| ADM-029 | AI threshold management | `POST /v1/admin/thresholds`, `POST /thresholds/:tid/decision`, `GET /thresholds/:rule/history|active` | models.manage / models.approve |
| ADM-025 | Notification provider/template configuration | `GET/POST /v1/admin/notification-templates`, `GET /notification-templates/:code/history` (providers are environment configuration) | notifications.manage |
| ADM-040 | Configuration drift | `GET /v1/admin/config-check`, `GET /v1/admin/db/drift` | ops.manage |
| ADM-031 | Evidence storage dashboard | `POST /v1/admin/db/capacity`, `GET /v1/admin/db/capacity/growth` | ops.manage |
| ADM-032 | Backup and restore dashboard | backup verification results are job results: `GET /v1/admin/jobs?type=backup.verify` | jobs.manage |
| ADM-035 | Operational alert console | Batch 4 `ops/alerts` (unchanged) | ops.manage |
| INV-028 | Intervention audit history | `GET /v1/admin/sessions/:id/interventions`, `GET /v1/admin/sessions/:id/history` | audit.view / session.view |
| REV-004 | Conflict-of-interest declaration | `POST /v1/incidents/:iid/coi` | incident.coi |
| REV-006 | Decision history viewer | `GET /v1/incidents/:iid/decisions`, `GET /v1/incidents/:iid/reversals` | incident.manage |
| REV-008 | Procedural fairness checklist | `GET /v1/incidents/:iid/checklist`, `POST /v1/incidents/:iid/checklist/:step` | incident.review |
| REV-012 | Case closure workspace | `GET /v1/incidents/:iid/closure-check`, `POST /v1/incidents/:iid/reopen` | incident.manage / incident.reopen |
| SUP-007 | Job failure inspection | `GET /v1/admin/jobs?status=dead` | jobs.manage |
| SUP-008 | Notification delivery inspection | `GET /v1/admin/notifications/:nid` (status history) | notifications.manage |
| SUP-012 | Service outage notices | none (no outage-notice store was built) | — |

Every other UI/UX code has no new backend and no page.
