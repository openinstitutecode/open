# Batch G6 feature register

Colour legend as in earlier batches: green built, yellow partial, blank unbuilt. G6 adds no new colour.

| Status | Code | Feature | Where | Notes |
|---|---|---|---|---|
| 🟩 | PRO-G6-REV-001 | Review turnaround tiers | src/services/g6/PRO-G6-REV-001.review-turnaround.js | Per-exam tier decides how long a case may wait for a decision. Board of overdue, due soon, on track; on-time share over 30 days. Tested through the API and in a real browser. On-time uses the exam's tier today, not at the time of the decision (stated in the service's limitations). |
| 🟩 | PRO-G6-STF-001 | Invigilator staffing plan | src/services/g6/PRO-G6-STF-001.staffing-plan.js | Enrolled candidates against rostered invigilators at a ratio of 5 to 100 per exam (default 25), one spare once three or more are needed. Rostered names are not shifts. |
| 🟩 | (migration 014) | Indexes for 16 unindexed links between tables | migrations/014_g6_indexes.sql | Found by the index check on the Database page; the check now passes. |
| 🟩 | (route) | DELETE /v1/admin/api/deprecations | src/api/routes-b5.js | Withdraws a retirement mark; the service could do it but no route existed. |
| 🟩 | (routes) | Read routes added so a screen can list instead of asking for an id | routes-b5/b6/b7 | admin sessions, notifications, notification template versions, thresholds, build manifests, runbook runs, runbook import, cases for portal release; kill switch abilities. |
| 🟩 | (fix) | Static app files have their own rate class | PRO-SEC-007, routes.js | The web app is about 130 files; the shared public bucket allowed 60 in a burst, so a page load could be refused (HTTP 429). |
| ⬜ | (not built) | Mid-exam knowledge challenge questions | | Found in the research, not started. Needs candidate-side screens and a source of enrolment facts to ask about. |
