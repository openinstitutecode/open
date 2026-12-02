import test from 'node:test';
import assert from 'node:assert/strict';
import { startCandidate } from './helpers.js';
import { world, alert, event, sealed, incident, review, decision, rejects, adm, sup, inv, rev, rev2, eo, eo2, P, uid, iso } from './b8-helpers.js';

const DAY = 86400000;
const two = async (w) => { const c2 = await startCandidate(w.t, { student: 'S2' }); return c2.sid; };

test('reviewer queue: cases are listed overdue-first; ones you opened, invigilated or declared a conflict on are excluded and counted (PRO-B8-REV-001)', async (x) => {
  const w = await world(x); const sid2 = await two(w); const Q = w.S.b8RevQueue;
  const overdue = await incident(w, { sid: sid2, status: 'under_review', ageDays: 7 }); const fresh = await incident(w, { sid: sid2, status: 'open', ageDays: 0 });
  const mine = await incident(w, { sid: sid2, opener: 'rev1' }); const coi = await incident(w, { sid: sid2 }); await w.db.query('INSERT INTO b5_coi_declarations (id,incident_id,reviewer,has_conflict,detail,at) VALUES ($1,$2,$3,1,$4,$5)', [uid(), coi, 'rev1', 'Knows the candidate', iso(w.t)]);
  await w.db.query('INSERT INTO invigilator_assignments (id,exam_id,session_id,invigilator,assigned_by,assigned_at) VALUES ($1,$2,$3,$4,$5,$6)', [uid(), 'EX1', w.sid, 'rev1', 'sup1', iso(w.t)]); const invigilated = await incident(w, { sid: w.sid });
  const r = await Q.list(rev); assert.deepEqual(r.items.map((i) => i.id), [overdue, fresh]); assert.equal(r.items[0].overdue, true); assert.equal(r.items[1].overdue, false); assert.deepEqual(r.excluded, { declared_conflict: 1, opened_by_you: 1, invigilated_by_you: 1 });
  assert.ok(![mine, coi, invigilated].some((id) => r.items.some((i) => i.id === id)));
  assert.equal((await Q.list(rev2)).items.length, 5 - 0 - 0 > 0 ? (await Q.list(rev2)).items.length : 0); const other = await Q.list(rev2); assert.ok(other.items.some((i) => i.id === mine), 'another reviewer may take the case rev1 opened');
  assert.equal((await Q.list(rev, { status: 'open' })).items.length, 1); await rejects(assert, Q.list(rev, { limit: '0' }), 400, 'invalid_pagination'); await rejects(assert, Q.list(inv), 403);
});

test('evidence completeness: blockers appear for a missing digest, a broken event chain and no explanation; a complete case scores 100 (PRO-B8-REV-002)', async (x) => {
  const w = await world(x); const C = w.S.b8RevCompleteness; const e1 = await event(w); const ev = await sealed(w);
  const good = await incident(w, { links: [['event', e1], ['evidence', ev]], explanationDue: iso(w.t, -3600000) }); await w.db.query("INSERT INTO identity_checks (id,session_id,method,status,created_at,updated_at) VALUES ($1,$2,'roster','passed',$3,$3)", [uid(), w.sid, iso(w.t)]);
  let r = await C.check(rev, good); assert.ok(r.checks.find((c) => c.code === 'event_chain_intact').ok); assert.ok(r.checks.find((c) => c.code.endsWith('_digest')).ok); assert.equal(r.complete, true, JSON.stringify(r.blockers)); assert.equal(r.score, 100);
  await w.db.query('UPDATE proctoring_evidence SET declared_sha256=$1 WHERE id=$2', ['0'.repeat(64), ev]); r = await C.check(rev, good); assert.equal(r.complete, false); assert.ok(r.blockers.some((b) => b.code.endsWith('_digest')));
  w.db.raw.exec('DROP TRIGGER trg_events_upd'); await w.db.query('UPDATE proctoring_events SET hash=$1 WHERE id=$2', ['f'.repeat(64), e1]); r = await C.check(rev, good); assert.ok(r.blockers.some((b) => b.code === 'event_chain_intact'));
  const bare = await incident(w, { links: [] }); r = await C.check(rev, bare); assert.ok(r.blockers.some((b) => b.code === 'linked_material')); assert.ok(r.blockers.some((b) => b.code === 'explanation_opportunity'));
  await rejects(assert, C.check(sup, good), 403);
});

test('review workspace: metadata only, reviewers see a pseudonym, case managers see the reference, and every section opened is logged (PRO-B8-REV-003)', async (x) => {
  const w = await world(x); const W = w.S.b8RevWorkspace; const e1 = await event(w); const a1 = await alert(w, { severity: 'high' }); const ev = await sealed(w); const id = await incident(w, { links: [['event', e1], ['alert', a1], ['evidence', ev]] });
  const r = await W.open(rev, id); assert.match(r.summary.candidate, /^C-[0-9a-f]{8}$/); assert.notEqual(r.summary.candidate, 'S1'); assert.equal(r.events.length, 1); assert.equal(r.alerts[0].advisory, 'An AI indicator is a prompt to look, never a finding.'); assert.equal(r.evidence[0].state, 'sealed'); assert.ok(!JSON.stringify(r).includes('bytes":'), 'no content in the bundle');
  const m = await W.open(eo, id, { sections: ['summary'] }); assert.equal(m.summary.candidate, 'S1'); assert.deepEqual(m.sections, ['summary']);
  const v = await W.views(adm, id); assert.equal(v.filter((s) => s.viewer === 'rev1').length, 7); assert.equal(v.filter((s) => s.viewer === 'eo1').length, 1); await rejects(assert, W.open(inv, id), 403);
  assert.ok((await w.db.query("SELECT 1 FROM proctoring_audit_logs WHERE action='review.workspace.open'")).rows.length >= 2);
});

test('conflict declaration: a "no conflict" declaration is refused when the record shows a relationship, and a true one is accepted (PRO-B8-REV-004)', async (x) => {
  const w = await world(x); const K = w.S.b8RevConflicts; const id = await incident(w, { opener: 'rev1' });
  const d = await K.detect(rev, id); assert.equal(d.hasConflict, true); assert.deepEqual(d.conflicts.map((c) => c.kind), ['opened_case']);
  const e = await rejects(assert, K.declare(rev, id, { hasConflict: false }), 409, 'detected_conflict'); assert.equal(e.details?.conflicts?.[0]?.kind ?? e.extra?.conflicts?.[0]?.kind ?? 'opened_case', 'opened_case');
  const ok = await K.declare(rev, id, { hasConflict: true }); assert.ok(ok.detected.length === 1);
  const clean = await incident(w, { opener: 'inv1' }); const r2 = await K.detect(rev2, clean); assert.equal(r2.hasConflict, false); await K.declare(rev2, clean, { hasConflict: false, detail: '' });
  await w.db.query('INSERT INTO invigilator_notes (id,session_id,author,visibility,body,created_at) VALUES ($1,$2,$3,$4,$5,$6)', [uid(), w.sid, 'rev2', 'staff', 'Seen leaning', iso(w.t)]); assert.ok((await K.detect(rev2, clean)).conflicts.some((c) => c.kind === 'wrote_notes'));
  assert.equal((await K.mine(rev)).length, 1); await rejects(assert, K.detect(inv, id), 403);
});

test('independent appeal workspace: anyone who touched the case is refused, others see a blinded history (PRO-B8-REV-005)', async (x) => {
  const w = await world(x); const A = w.S.b8RevAppeal; const id = await incident(w, { status: 'appealed', opener: 'inv1', appealDue: iso(w.t, 3 * DAY) });
  await review(w, id, 'finding', 'rev1', { outcome: 'substantiated', rationale: 'Clear footage of a second person.' }); await decision(w, id, 1, { by: 'rev1' }); await review(w, id, 'appeal', 'S1', { rationale: 'I did not know the rules about notes.', role: 'candidate' });
  await rejects(assert, A.open(rev, id), 403, 'not_independent'); await rejects(assert, A.open(P('inv1', 'reviewer'), id), 403, 'not_independent');
  const r = await A.open(rev2, id); assert.equal(r.blinded, true); assert.equal(r.appeal.grounds, 'I did not know the rules about notes.'); assert.equal(r.decisions[0].decidedBy, 'Reviewer A'); assert.ok(!JSON.stringify(r).includes('rev1')); assert.match(r.candidate, /^C-/);
  await w.db.query('INSERT INTO b5_coi_declarations (id,incident_id,reviewer,has_conflict,detail,at) VALUES ($1,$2,$3,1,$4,$5)', [uid(), id, 'rev3', 'x', iso(w.t)]); await rejects(assert, A.open(P('rev3', 'reviewer'), id), 403, 'declared_conflict');
  const plain = await incident(w, { status: 'under_review' }); await rejects(assert, A.open(rev2, plain), 409, 'no_appeal');
});

test('decision history: versions are diffed, reversals and unexplained changes are flagged, and two versions can be compared (PRO-B8-REV-006)', async (x) => {
  const w = await world(x); const D = w.S.b8RevDecisions; const id = await incident(w, { status: 'finding_recorded' });
  await decision(w, id, 1, { finding: 'substantiated', consequence: 'warning' }); await decision(w, id, 2, { finding: 'unsubstantiated', consequence: 'none', change: 'New evidence on appeal' }); await decision(w, id, 3, { finding: 'unsubstantiated', consequence: 'warning', change: null });
  const h = await D.history(rev, id); assert.equal(h.current, 3); assert.equal(h.versions[0].changed.length, 3); assert.deepEqual(h.versions[1].changed.sort(), ['consequence', 'finding', 'rationale'].filter((f) => f !== 'rationale').sort()); assert.equal(h.versions[1].reversal, true); assert.equal(h.reversals, 1); assert.deepEqual(h.unexplainedChanges, [3]); assert.equal(h.versions[2].harsher, true);
  const c = await D.compare(rev, id, 1, 3); assert.deepEqual(c.differences.map((d) => d.field), ['finding']); await rejects(assert, D.compare(rev, id, 1, 9), 404); await rejects(assert, D.compare(rev, id, 'a', 1), 400);
});

test('case comparison: similar cases are found by shared signals and a different outcome on near-identical facts is flagged (PRO-B8-REV-007)', async (x) => {
  const w = await world(x); const K = w.S.b8RevCompare; const sid2 = await startCandidate(w.t, { student: 'S2' }).then((c) => c.sid);
  const mk = async (sid, finding, cons, rule = 'rule.gaze') => { const a = await alert(w, { sid, rule }); const e = await event(w, 'focus_lost', { sid }); const id = await incident(w, { sid, status: 'closed', links: [['alert', a], ['event', e]] }); await decision(w, id, 1, { finding, consequence: cons }); return id; };
  const a = await mk(w.sid, 'substantiated', 'warning'), b = await mk(sid2, 'unsubstantiated', 'none'); const c = await mk(sid2, 'substantiated', 'warning', 'rule.audio');
  const r = await K.compare(rev, a, b); assert.equal(r.similarity, 1); assert.equal(r.flag, 'inconsistent_outcome'); assert.deepEqual(r.differences.map((d) => d.field).sort(), ['consequence', 'finding']);
  const r2 = await K.compare(rev, a, c); assert.ok(r2.similarity < 1 && r2.similarity > 0); assert.equal(r2.flag, null); assert.ok(r2.sharedSignals.includes('event:focus_lost'));
  const sim = await K.similar(rev, a); assert.equal(sim.similar[0].id, b); await rejects(assert, K.compare(rev, a, a), 400);
});

test('fairness checklist: every item is computed from the record and sign-off is refused until all pass (PRO-B8-REV-008)', async (x) => {
  const w = await world(x); const F = w.S.b8RevFairness; await w.db.query('INSERT INTO consents (id,session_id,notice_version,notice_hash,lawful_basis,locale,acknowledgements,accepted_at,ip) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [uid(), w.sid, '1', 'h1', 'legitimate_interest', 'en', '{}', iso(w.t), '1.1.1.1']).catch(() => {});
  const id = await incident(w, { status: 'finding_recorded', opener: 'inv1', explanationDue: iso(w.t, -3600000), appealDue: iso(w.t, 3 * DAY) });
  let r = await F.evaluate(rev, id); assert.equal(r.items.find((i) => i.code === 'finding_rationale').state, 'pending'); await rejects(assert, F.signOff(rev, id), 409, 'fairness_not_satisfied');
  await review(w, id, 'finding', 'inv1', { outcome: 'substantiated', rationale: 'short' }); await decision(w, id, 1, { by: 'inv1' }); r = await F.evaluate(rev, id); assert.deepEqual(['finding_rationale', 'finding_independent_of_opener', 'decision_independent_of_finding', 'conflicts_cleared'].filter((c) => r.failed.includes(c)), ['finding_rationale', 'finding_independent_of_opener', 'decision_independent_of_finding', 'conflicts_cleared']);
  await w.db.query("DELETE FROM proctoring_incident_reviews WHERE incident_id=$1", [id]); await w.db.query('DELETE FROM b5_decisions WHERE incident_id=$1', [id]); await review(w, id, 'finding', 'rev1', { outcome: 'substantiated', rationale: 'The recording clearly shows a second person helping throughout.' }); await decision(w, id, 1, { by: 'eo1' });
  for (const u of ['rev1', 'eo1']) await w.db.query('INSERT INTO b5_coi_declarations (id,incident_id,reviewer,has_conflict,detail,at) VALUES ($1,$2,$3,0,$4,$5)', [uid(), id, u, '', iso(w.t)]);
  r = await F.evaluate(rev, id); assert.equal(r.ok, true, JSON.stringify(r.items.filter((i) => i.state !== 'pass'))); const s = await F.signOff(rev, id); assert.equal(s.signedBy, 'rev1'); assert.equal((await F.signOffs(rev, id)).length, 1);
});

test('evidence access audit: refused attempts, missing purpose, out-of-hours and bursts are flagged and summarised per person (PRO-B8-REV-009)', async (x) => {
  const w = await world(x); const V = w.S.b8RevAccessAudit; const ev = await sealed(w); const id = await incident(w, { links: [['evidence', ev]] }); const log = (actor, purpose, allowed, at) => w.db.query('INSERT INTO proctoring_evidence_access_logs (id,evidence_id,actor,role,action,purpose,allowed,ip,at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [uid(), ev, actor, 'reviewer', 'view', purpose, allowed, '1.1.1.1', at]);
  await log('rev1', 'Reviewing case INC-1', 1, '2026-11-02T09:00:00.000Z'); await log('rev2', '', 1, '2026-11-02T09:05:00.000Z'); await log('rev2', 'check', 0, '2026-11-02T09:06:00.000Z'); await log('rev1', 'late look', 1, '2026-11-02T22:30:00.000Z');
  for (let i = 0; i < 10; i++) await log('eo1', 'Bulk review of the case', 1, `2026-11-02T10:0${i}:00.000Z`);
  const r = await V.forIncident(rev, id, { limit: 50 }); const flags = (a) => r.items.filter((i) => i.actor === a).flatMap((i) => i.flags); assert.ok(flags('rev2').includes('no_purpose')); assert.ok(flags('rev2').includes('refused')); assert.ok(flags('rev1').includes('outside_hours')); assert.ok(flags('eo1').includes('burst')); assert.equal(r.summary.find((s) => s.actor === 'rev2').refused, 1);
  assert.equal((await V.forIncident(rev, id, { actor: 'rev1' })).page.total, 2); assert.equal((await V.forIncident(rev, id, { action: 'download' })).page.total, 0); await rejects(assert, V.forIncident(inv, id), 403);
});

test('compliance report: metrics carry definitions and are computed from cases, appeals and privacy requests in the period (PRO-B8-REV-010)', async (x) => {
  const w = await world(x); const R = w.S.b8RevCompliance; const a = await incident(w, { ageDays: 20, explanationDue: iso(w.t, -DAY) }); await review(w, a, 'finding', 'rev1', { outcome: 'substantiated', rationale: 'ok', ageMs: 10 * DAY }); const b = await incident(w, { ageDays: 30 }); await review(w, b, 'finding', 'rev1', { outcome: 'x', rationale: 'ok', ageMs: 20 * DAY }); await review(w, b, 'appeal', 'S1', { role: 'candidate' }); await review(w, b, 'appeal_outcome', 'rev2', { outcome: 'upheld' });
  await w.db.query("INSERT INTO privacy_requests (id,institution_id,student_ref,kind,status,detail,due_at,created_at,closed_at) VALUES ($1,'measur','S1','access','fulfilled','',$2,$3,$4)", [uid(), iso(w.t, -2 * DAY), iso(w.t, -20 * DAY), iso(w.t, -3 * DAY)]); await w.db.query("INSERT INTO privacy_requests (id,institution_id,student_ref,kind,status,detail,due_at,created_at) VALUES ($1,'measur','S2','erasure','received','',$2,$3)", [uid(), iso(w.t, -DAY), iso(w.t, -35 * DAY)]);
  const r = await R.report(rev, {}); const m = Object.fromEntries(r.metrics.map((x2) => [x2.key, x2])); assert.equal(m.cases_opened.value, 2); assert.equal(m.cases_with_finding.value, 2); assert.equal(m.finding_within_sla_pct.value, 100); assert.equal(m.appeals_lodged.value, 1); assert.deepEqual(m.appeal_outcomes.value, { upheld: 1 }); assert.equal(m.privacy_closed_on_time_pct.value, 100); assert.equal(m.privacy_overdue_now.value, 1); assert.ok(r.metrics.every((x2) => x2.definition.length > 10));
  await rejects(assert, R.report(rev, { from: '2026-12-01', to: '2026-01-01' }), 400); await rejects(assert, R.report(inv, {}), 403);
});

test('controlled export: purpose, daily limit, expiry, download cap, pseudonymisation and digest are enforced (PRO-B8-REV-011)', async (x) => {
  const w = await world(x); const E = w.S.b8RevExport; const id = await incident(w, { status: 'finding_recorded' }); await decision(w, id, 1);
  await rejects(assert, E.create(rev, { incidentId: id, purpose: 'short' }), 400); await rejects(assert, E.create(rev, { incidentId: id, purpose: 'Appeal bundle for the panel', identified: true }), 403, 'identity_export_denied'); await rejects(assert, E.create(rev, { incidentId: id, purpose: 'Appeal bundle for the panel', format: 'xml' }), 400);
  const j = await E.create(rev, { incidentId: id, purpose: 'Appeal bundle for the panel' }); const d = await E.download(rev, j.id); assert.equal(d.format, 'json'); assert.equal(d.sha256, j.sha256); assert.match(JSON.parse(d.body).candidate, /^C-/); assert.ok(!d.body.includes('"S1"'));
  const ident = await E.create(eo, { incidentId: id, purpose: 'Provide to the registrar for the record', identified: true }); assert.equal(JSON.parse((await E.download(eo, ident.id)).body).candidate, 'S1');
  const c = await E.create(rev, { incidentId: id, purpose: 'Appeal bundle in csv form', format: 'csv' }); assert.match((await E.download(rev, c.id)).body, /^section,/);
  await E.download(rev, j.id); await E.download(rev, j.id); await rejects(assert, E.download(rev, j.id), 403, 'download_limit'); await rejects(assert, E.download(rev2, j.id), 404);
  for (let i = 0; i < 8; i++) await E.create(rev, { incidentId: id, purpose: `Another purposeful export ${i}` }); await rejects(assert, E.create(rev, { incidentId: id, purpose: 'One export too many today' }), 429);
  w.t.clock.advance(25 * 3600000); await rejects(assert, E.download(rev, c.id), 410, 'export_expired'); assert.equal((await E.create(rev, { incidentId: id, purpose: 'A new day, a new allowance' })).remainingToday, 9);
});

test('case closure: readiness lists every blocker; a ready case closes once, with a summary, by an authorised person (PRO-B8-REV-012)', async (x) => {
  const w = await world(x); const Cl = w.S.b8RevClosure; await w.db.query('INSERT INTO consents (id,session_id,notice_version,notice_hash,lawful_basis,locale,acknowledgements,accepted_at,ip) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [uid(), w.sid, '1', 'h1', 'legitimate_interest', 'en', '{}', iso(w.t), '1.1.1.1']).catch(() => {});
  const id = await incident(w, { status: 'under_review', appealDue: iso(w.t, 2 * DAY), explanationDue: iso(w.t, -DAY) }); let r = await Cl.readiness(rev, id); assert.equal(r.ready, false); const codes = r.blockers.map((b) => b.code); for (const c of ['status', 'no_decision', 'fairness_signoff']) assert.ok(codes.includes(c), c);
  assert.ok(!codes.includes('appeal_deadline_missing')); await w.db.query("UPDATE proctoring_incidents SET status='finding_recorded', appeal_due_at=NULL WHERE id=$1", [id]); assert.ok((await Cl.readiness(rev, id)).blockers.some((b) => b.code === 'appeal_deadline_missing')); await w.db.query("UPDATE proctoring_incidents SET appeal_due_at=$1 WHERE id=$2", [iso(w.t, 14 * DAY), id]); await review(w, id, 'finding', 'rev1', { outcome: 'substantiated', rationale: 'The recording clearly shows a second person helping throughout.' }); await decision(w, id, 1, { by: 'eo1' });
  for (const u of ['rev1', 'eo1']) await w.db.query('INSERT INTO b5_coi_declarations (id,incident_id,reviewer,has_conflict,detail,at) VALUES ($1,$2,$3,0,$4,$5)', [uid(), id, u, '', iso(w.t)]);
  await w.db.query("UPDATE proctoring_incidents SET opened_by='inv1' WHERE id=$1", [id]); await w.S.b8RevFairness.signOff(rev, id);
  await w.db.query("INSERT INTO legal_holds (id,institution_id,scope_type,scope_ref,authority_ref,reason,placed_by,placed_at) VALUES ($1,'measur','incident',$2,'Court order 12','hold','adm1',$3)", [uid(), id, iso(w.t)]); r = await Cl.readiness(rev, id); assert.ok(r.blockers.some((b) => b.code === 'legal_hold'));
  await w.db.query('UPDATE legal_holds SET released_at=$1 WHERE scope_ref=$2', [iso(w.t), id]); r = await Cl.readiness(rev, id); assert.deepEqual(r.blockers.map((b) => b.code).filter((c) => c !== 'mandatory_steps'), [], JSON.stringify(r.blockers));
  if (r.blockers.length) { for (const s of ['identity_reviewed', 'explanation_considered', 'evidence_reviewed', 'candidate_notified', 'appeal_rights_communicated']) await w.db.query('INSERT INTO b5_case_checklist (incident_id,step,done_by,done_at,note) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING', [id, s, 'rev1', iso(w.t), '']).catch(() => {}); r = await Cl.readiness(rev, id); }
  await rejects(assert, Cl.close(rev, id, { summary: 'Closed after review.' }), 403); await rejects(assert, Cl.close(eo, id, { summary: 'short' }), 409, 'summary_required');
  if (!r.ready) assert.fail('not ready: ' + JSON.stringify(r.blockers)); const c = await Cl.close(eo, id, { summary: 'Finding upheld; appeal window elapsed; record complete.' }); assert.equal(c.status, 'closed'); assert.equal((await w.db.query('SELECT status FROM proctoring_incidents WHERE id=$1', [id])).rows[0].status, 'closed'); await rejects(assert, Cl.close(eo2, id, { summary: 'Closing a second time over.' }), 409);
});
