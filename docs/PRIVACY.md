# Privacy, data protection and breach response

This is an operating guide, **not legal advice**. Your Data Protection Officer (DPO) and counsel decide what applies to you under the Kenya Data Protection Act, 2019 and any other law. The software gives you controls and records; it cannot make those decisions.

## What the system collects (and only if the exam policy turns it on)
Webcam (stills and/or live view), microphone indicators, screen share, second camera, browser activity events, answers, identity photo. Each collection setting requires a written justification (minimum 15 characters) in the policy; settings without one are rejected. Candidates see a notice (version and hash recorded) and must acknowledge it before the exam starts.

## Privacy impact assessment (PIA)
With `PROCTOR_REQUIRE_PIA=1` the service refuses collection settings unless a current, approved assessment covers them. Complete this template, have your DPO approve it, then record the approval through the privacy API.

1. **Purpose and necessity** — why this examination needs each monitoring measure; less intrusive alternatives considered (open-book, oral exam, in-person invigilation).
2. **Data inventory** — per measure: what, how often, where stored, who can see it, retention period.
3. **Lawful basis and consent/notice** — how candidates are told; what happens if they refuse (a fair alternative must exist).
4. **Proportionality** — profile chosen (`low_stakes_quiz` … `high_stakes`) and why.
5. **Risks to candidates** — false accusations, discrimination (lighting, skin tone, disability, shared homes, bandwidth), chilling effects, breaches.
6. **Mitigations** — human decisions only; no automatic penalties; accommodations; appeals; review of fairness reports.
7. **Retention and deletion** — default periods, legal holds, deletion certificates.
8. **Sign-off** — DPO, exam board, date, review date.

## Mapping to Kenya DPA duties
`GET /v1/privacy/kenya-dpa` (privacy.manage) lists duties against the controls present and whether they are switched on. It is a self-assessment aid. Gaps it reports are yours to close; "all green" does not mean compliant.

## Candidate rights
Access, correction, objection and deletion requests are tracked with deadlines (privacy requests API). Deletion respects legal holds, removes evidence and issues a signed certificate. Backups made earlier still hold copies until they expire (docs/OPERATIONS.md).

## Breach playbook
1. **Detect** — alert, report from staff, or provider notice.
2. **Open** — `POST /v1/security/incidents` (ops.manage): a register entry starts a 72-hour notification clock (configured value; confirm the legal period with counsel).
3. **Contain** — `POST /v1/security/incidents/:id/contain`: rotate keys, revoke tokens, isolate hosts; record what was done.
4. **Assess** — what data, how many candidates, risk of harm. Evidence is encrypted: say whether the keys were exposed.
5. **Decide with your DPO** whether the Data Commissioner and the affected candidates must be told. The service prepares drafts; a human sends them.
6. **Advance and close** — `POST /v1/security/incidents/:id/advance`; keep the register for audit.
7. **Learn** — update the PIA, add a test.

## Retention defaults and access
Staff access to evidence needs a purpose in the form `<code>: <reason>`, is logged, and is limited by role and assignment. Review the audit log (admin → audit) regularly.
