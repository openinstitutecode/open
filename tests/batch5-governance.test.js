import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';

const mfa = { amr: ['mfa'] };
const admin = (t, sub = 'adm1') => t.jwt(sub, 'admin', mfa);
const cnt = async (t, sql, p = []) => Number((await t.ctx.db.query(sql, p)).rows[0].n);

test('session state machine and history: illegal transitions are refused by the database itself, every legal one is logged, the history and intervention views are scoped and audited (PRO-B5-SES-001, SES-018, SES-024)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; await seedExam(t); const c = await startCandidate(t); const tok = admin(t);
  const rules = (await t.api('GET', '/v1/admin/sessions/transition-rules', { token: t.jwt('inv', 'invigilator', mfa) })).body; assert.equal(rules.rules.length, 34); assert.deepEqual(rules.terminal, ['closed']); assert.ok(rules.transitions.active.includes('submitted'));
  await assert.rejects(t.ctx.db.query("UPDATE proctoring_sessions SET state='waiting' WHERE id=$1", [c.sid]), (e) => S.b5SessionStates.isIllegalTransitionError(e));
  await assert.rejects(S.b5SessionStates.assert('closed', 'active'), (e) => e.code === 'illegal_session_transition'); await S.b5SessionStates.assert('active', 'paused'); await S.b5SessionStates.assert('active', 'active');
  assert.equal(await S.b5SessionStates.legal('submitted', 'active'), false);
  assert.equal((await c.live('POST', '/v1/live/submit', {})).status, 200); await assert.rejects(t.ctx.db.query("UPDATE proctoring_sessions SET state='active' WHERE id=$1", [c.sid]), /illegal session transition/);
  assert.ok(['submitted', 'closed'].includes((await t.ctx.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0].state));
  const h = (await t.api('GET', `/v1/admin/sessions/${c.sid}/history`, { token: tok })).body; const path = h.transitions.map((x2) => `${x2.from}>${x2.to}`); assert.deepEqual(path.slice(0, 3), ['waiting>admitted', 'admitted>active', 'active>submitted']);
  assert.equal((await t.api('GET', `/v1/admin/sessions/${c.sid}/history`, { token: t.jwt('S1', 'candidate', { student_ref: 'S1' }) })).status, 403);
  assert.equal((await S.b5SessionHistory.history({ userRef: 'x', roles: ['admin'], inst: 'other-inst' }, c.sid).catch((e) => e.status)), 404, 'institution scoping');
  await S.auditLog.record({ actor: 'inv1', role: 'invigilator', action: 'session.lock', targetType: 'session', targetId: c.sid, details: { reason: 'second device seen', via: 'manual' } }); await S.auditLog.record({ actor: 'eo1', role: 'exam_officer', action: 'session.extension', targetType: 'session', targetId: c.sid, details: { reason: 'power cut', minutes: 15 } }); await S.auditLog.record({ actor: 'x', role: 'admin', action: 'unrelated.thing', targetType: 'session', targetId: c.sid, details: {} });
  const iv = (await t.api('GET', `/v1/admin/sessions/${c.sid}/interventions`, { token: tok })).body.interventions; assert.deepEqual(iv.map((i) => [i.actor, i.action, i.reason]), [['inv1', 'session.lock', 'second device seen'], ['eo1', 'session.extension', 'power cut']]); assert.equal(iv[1].change.minutes, 15);
  assert.equal(await cnt(t, "SELECT COUNT(*) AS n FROM proctoring_audit_logs WHERE action='session.interventions.view'"), 1); assert.equal((await t.api('GET', `/v1/admin/sessions/${c.sid}/interventions`, { token: t.jwt('inv', 'invigilator', mfa) })).status, 403);
});

test('session reconciliation: contradictions between session, submission, evidence and the transition log are reported, never silently rewritten (PRO-B5-SES-021)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; await seedExam(t); const c = await startCandidate(t); const tok = admin(t);
  let r = (await t.api('POST', '/v1/admin/sessions/reconcile', { token: tok })).body; assert.equal(r.ok, true, JSON.stringify(r.findings));
  await t.ctx.db.query("UPDATE proctoring_sessions SET state='submitted', submitted_at='2026-11-02T08:30:00Z' WHERE id=$1", [c.sid]);
  r = await S.b5SessionReconcile.reconcile(P()); assert.deepEqual(r.findings.map((f) => f.kind), ['submitted_without_submission']); assert.deepEqual(r.findings[0].ids, [c.sid]);
  assert.equal((await t.ctx.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0].state, 'submitted', 'detection does not repair');
  await t.ctx.db.query("INSERT INTO proctoring_submissions (session_id, answers_hash, answer_count, receipt_code, reason, submitted_at) VALUES ($1,'h',0,'R-1','candidate','2026-11-02T08:30:00Z')", [c.sid]); r = await S.b5SessionReconcile.reconcile(P()); assert.equal(r.ok, true, 'consistent once the submission record exists');
  await t.ctx.db.query('DROP TRIGGER b5_session_state_guard'); await t.ctx.db.query("UPDATE proctoring_sessions SET state='active', submitted_at=NULL WHERE id=$1", [c.sid]); r = await S.b5SessionReconcile.reconcile(P()); assert.deepEqual(r.findings.map((f) => f.kind).sort(), ['state_differs_from_transition_log', 'submission_but_open_session']);
  t.clock.advance(3 * 3600000); r = await S.b5SessionReconcile.reconcile(P()); assert.ok(r.findings.some((f) => f.kind === 'overdue_open_session'));
  assert.equal((await t.api('POST', '/v1/admin/sessions/reconcile', { token: t.jwt('inv', 'invigilator', mfa) })).status, 403); assert.equal(await cnt(t, "SELECT COUNT(*) AS n FROM proctoring_audit_logs WHERE action='session.reconcile'"), 5);
  assert.equal(await cnt(t, "SELECT COUNT(*) AS n FROM b5_check_runs WHERE kind='session_reconcile'"), 5);
});

async function incident(t, c) {
  const eventId = (await t.ctx.record(c.sid, { type: 'integrity_failure', payload: { check: 'test' } })).id; const sup = t.jwt('sup1', 'supervisor', mfa);
  const r = await t.api('POST', '/v1/incidents', { token: sup, body: { sessionId: c.sid, summary: 'Left the exam window for nine seconds', eventIds: [eventId] } }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.id;
}
const P = (u = 'adm1', role = 'admin') => ({ userRef: u, roles: [role], inst: 'measur', mfa: true });

test('incident governance: conflict declarations, the fairness checklist, closure validation, versioned decisions, reopening and reversal history (PRO-B5-INC-008, INC-016, INC-017, INC-018, INC-022, INC-024)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; await seedExam(t); const c = await startCandidate(t); const iid = await incident(t, c);
  const rev = t.jwt('rev1', 'reviewer', mfa); const rev2 = t.jwt('rev2', 'reviewer', mfa); const eo = t.jwt('eo1', 'exam_officer', mfa); const eo2 = t.jwt('eo2', 'exam_officer', mfa);
  t.ctx.config.b5.requireCoi = true; t.ctx.config.b5.requireClosureChecklist = true;
  await t.api('POST', `/v1/incidents/${iid}/request-explanation`, { token: eo, body: { hours: 72 } }); await t.api('POST', `/v1/incidents/${iid}/explanation`, { token: c.tok, body: { text: 'My notification popped up and I clicked away by accident.' } });
  const finding = (tok) => t.api('POST', `/v1/incidents/${iid}/finding`, { token: tok, body: { finding: 'inconclusive', rationale: 'Explanation is plausible and the evidence is brief; nothing further to conclude.' } });
  let r = await finding(rev); assert.equal(r.status, 403); assert.equal(r.body.error.code, 'coi_declaration_required');
  assert.equal((await t.api('POST', `/v1/incidents/${iid}/coi`, { token: rev2, body: { hasConflict: true, detail: 'x' } })).status, 400); assert.equal((await t.api('POST', `/v1/incidents/${iid}/coi`, { token: rev2, body: { hasConflict: true, detail: 'Teaches this candidate and supervised the exam' } })).status, 200);
  r = await finding(rev2); assert.equal(r.status, 403); assert.equal(r.body.error.code, 'coi_conflict'); assert.equal((await t.api('POST', `/v1/incidents/${iid}/coi`, { token: rev2, body: { hasConflict: false } })).status, 409, 'a declaration cannot be changed afterwards');
  assert.equal((await t.api('POST', `/v1/incidents/${iid}/coi`, { token: rev, body: { hasConflict: 'no' } })).status, 400); assert.equal((await t.api('POST', `/v1/incidents/${iid}/coi`, { token: rev, body: { hasConflict: false } })).status, 200);
  assert.equal((await t.api('POST', `/v1/incidents/${iid}/coi`, { token: t.jwt('inv', 'invigilator', mfa), body: { hasConflict: false } })).status, 403);
  assert.equal((await finding(rev)).status, 200);
  // checklist + closure
  let ck = (await t.api('GET', `/v1/incidents/${iid}/checklist`, { token: rev })).body; assert.deepEqual(ck.steps.filter((s) => s.done).map((s) => s.step).sort(), ['coi_declared', 'explanation_window_offered', 'finding_rationale_recorded']); assert.equal(ck.complete, false);
  assert.equal((await t.api('POST', `/v1/incidents/${iid}/checklist/coi_declared`, { token: rev, body: {} })).status, 400, 'derived steps cannot be ticked by hand'); assert.equal((await t.api('POST', `/v1/incidents/${iid}/checklist/evidence_reviewed`, { token: t.jwt('inv', 'invigilator', mfa), body: {} })).status, 403);
  const dec = (tok, rationale = 'Brief, accidental; recommend no action by the academic authority.') => t.api('POST', `/v1/incidents/${iid}/decision`, { token: tok, body: { consequence: 'none', rationale } });
  r = await dec(eo); assert.equal(r.status, 403); assert.equal(r.body.error.code, 'coi_declaration_required', 'the decision-maker declares too'); assert.equal((await t.api('POST', `/v1/incidents/${iid}/coi`, { token: eo, body: { hasConflict: false } })).status, 200);
  r = await dec(eo); assert.equal(r.status, 409); assert.equal(r.body.error.code, 'closure_checklist_incomplete'); assert.deepEqual(r.body.error.details.missing.sort(), ['candidate_notified', 'evidence_reviewed']);
  assert.deepEqual((await t.api('GET', `/v1/incidents/${iid}/closure-check`, { token: eo })).body.missing.sort(), ['candidate_notified', 'evidence_reviewed']);
  for (const step of ['candidate_notified', 'evidence_reviewed']) assert.equal((await t.api('POST', `/v1/incidents/${iid}/checklist/${step}`, { token: rev, body: { note: 'done' } })).status, 200); assert.equal((await t.api('POST', `/v1/incidents/${iid}/checklist/evidence_reviewed`, { token: rev, body: {} })).status, 409);
  r = await dec(eo); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal((await t.api('GET', `/v1/incidents/${iid}/checklist`, { token: rev })).body.steps.find((s) => s.step === 'decision_maker_independent').done, true);
  // versioning, reopening, reversal
  let v = (await t.api('GET', `/v1/incidents/${iid}/decisions`, { token: eo })).body; assert.equal(v.current, 1); assert.equal(v.versions[0].consequence, 'none'); assert.equal(v.versions[0].supersedes, null);
  assert.equal((await t.api('POST', `/v1/incidents/${iid}/reopen`, { token: eo2, body: { authorityRef: 'AC-2026/14', reason: 'short' } })).status, 400);
  const inc = (await t.ctx.db.query('SELECT status FROM proctoring_incidents WHERE id=$1', [iid])).rows[0]; assert.equal(inc.status, 'closed');
  assert.equal((await t.api('POST', `/v1/incidents/${iid}/reopen`, { token: t.jwt('inv', 'invigilator', mfa), body: { authorityRef: 'AC-2026/14', reason: 'New information supplied by the registrar after the decision' } })).status, 403);
  r = await t.api('POST', `/v1/incidents/${iid}/reopen`, { token: eo2, body: { authorityRef: 'AC-2026/14', reason: 'Appeal committee found the explanation was not fully considered' } }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.status, 'escalated');
  assert.equal((await t.api('POST', `/v1/incidents/${iid}/reopen`, { token: eo2, body: { authorityRef: 'AC-2026/14', reason: 'Reopening an already open case again here' } })).status, 409);
  assert.equal(await cnt(t, "SELECT COUNT(*) AS n FROM b5_case_reopenings WHERE incident_id=$1 AND prior_status='closed'", [iid]), 1);
  assert.equal((await t.api('POST', `/v1/incidents/${iid}/coi`, { token: eo2, body: { hasConflict: false } })).status, 200); r = await t.api('POST', `/v1/incidents/${iid}/decision`, { token: eo2, body: { consequence: 'none', rationale: 'Reconsidered after the committee ruling: explanation accepted in full.' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  v = (await t.api('GET', `/v1/incidents/${iid}/decisions`, { token: eo })).body; assert.equal(v.current, 2); assert.equal(v.versions[1].supersedes !== null, true); assert.match(v.versions[1].change_reason, /Appeal committee/); assert.equal(v.versions[1].decided_by, 'eo2');
  const rv = (await t.api('GET', `/v1/incidents/${iid}/reversals`, { token: eo })).body; assert.deepEqual(rv.reversals, []); assert.equal(rv.corrected, 1, 'same outcome re-decided is a correction, not a reversal');
  await t.ctx.db.query("UPDATE b5_decisions SET consequence='warning_recorded' WHERE version=2"); const rv2 = (await t.api('GET', `/v1/incidents/${iid}/reversals`, { token: eo })).body; assert.equal(rv2.reversals.length, 1); assert.equal(rv2.reversals[0].from.consequence, 'none'); assert.equal(rv2.reversals[0].to.consequence, 'warning_recorded'); assert.equal(rv2.reversals[0].by, 'eo2');
  assert.equal((await t.api('GET', `/v1/incidents/nope/decisions`, { token: eo })).status, 404);
});

test('conflict checks stay off by default and review deadlines escalate once per stage (PRO-B5-INC-008, INC-021)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; await seedExam(t); const c = await startCandidate(t); const iid = await incident(t, c); const rev = t.jwt('rev1', 'reviewer', mfa); const eo = t.jwt('eo1', 'exam_officer', mfa);
  await t.api('POST', `/v1/incidents/${iid}/request-explanation`, { token: eo, body: { hours: 72 } }); await t.api('POST', `/v1/incidents/${iid}/explanation`, { token: c.tok, body: { text: 'My notification popped up and I clicked away by accident.' } });
  assert.equal((await t.api('POST', `/v1/incidents/${iid}/finding`, { token: rev, body: { finding: 'inconclusive', rationale: 'Explanation is plausible and the evidence is brief; nothing more.' } })).status, 200, 'existing deployments are unaffected until they opt in');
  assert.deepEqual((await S.b5ReviewDeadlines.scan(P('adm1'))).escalated, []); t.clock.advance(4.5 * 86400000); let tok = t.jwt('adm1', 'admin', mfa);
  let r = (await t.api('POST', '/v1/admin/incidents/deadlines/scan', { token: tok, body: {} })).body; assert.equal(r.escalated.length, 1); assert.equal(r.escalated[0].stage, 'approaching'); assert.equal((await t.api('POST', '/v1/admin/incidents/deadlines/scan', { token: tok, body: {} })).body.escalated.length, 0, 'once per stage');
  t.clock.advance(2 * 86400000); tok = t.jwt('adm1', 'admin', mfa); r = (await t.api('POST', '/v1/admin/incidents/deadlines/scan', { token: tok, body: {} })).body; assert.equal(r.escalated[0].stage, 'missed'); assert.equal(await cnt(t, "SELECT COUNT(*) AS n FROM ops_alerts WHERE kind IN ('review_deadline_approaching','review_deadline_missed')"), 2);
  assert.equal((await t.api('POST', '/v1/admin/incidents/deadlines/scan', { token: t.jwt('inv', 'invigilator', mfa), body: {} })).status, 403);
});

test('model operations: registered, independently approved, deployed, rolled back; thresholds versioned with a second approver; the kill switch disables one capability only (PRO-B5-AIM-001, AIM-004, AIM-005, AIM-014, AIM-028, AIM-002)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const a1 = admin(t, 'adm1'); const a2 = admin(t, 'adm2'); const sha = 'ab'.repeat(32); const prov = { source: 'vendor-x v1', trainingDataRef: 'dataset-2026-03', evaluationRef: 'eval-report-12' };
  const reg = (tok, version, extra = {}) => t.api('POST', '/v1/admin/models', { token: tok, body: { name: 'face-presence', version, artifactSha256: sha, provenance: prov, ...extra } });
  assert.equal((await reg(a1, '1.0', { artifactSha256: 'nothex' })).status, 400); assert.equal((await reg(a1, '1.0', { provenance: { source: 'x' } })).status, 400); assert.equal((await reg(t.jwt('inv', 'invigilator', mfa), '1.0')).status, 403);
  const m1 = (await reg(a1, '1.0')).body.id; assert.equal((await reg(a1, '1.0')).status, 409); assert.equal((await t.api('GET', `/v1/admin/models/${m1}`, { token: a1 })).body.status, 'registered');
  assert.equal((await t.api('POST', '/v1/admin/model-workflows/face-check/deploy', { token: a1, body: { modelId: m1, reason: 'first deployment of the model' } })).status, 400, 'an unapproved model cannot serve');
  assert.equal((await t.api('POST', `/v1/admin/models/${m1}/decision`, { token: a1, body: { approve: true, reason: 'approving my own registration' } })).status, 403);
  assert.equal((await t.api('POST', `/v1/admin/models/${m1}/decision`, { token: a2, body: { approve: true, reason: 'evaluation report reviewed' } })).body.status, 'approved');
  assert.equal((await t.api('POST', '/v1/admin/model-workflows/face-check/deploy', { token: a1, body: { modelId: m1, reason: 'first deployment of the model' } })).status, 200);
  assert.equal((await S.b5ModelPins.resolve('face-check')).version, '1.0'); assert.equal((await t.api('POST', '/v1/admin/model-workflows/face-check/rollback', { token: a1, body: { reason: 'nothing to roll back to' } })).status, 409);
  const m2 = (await reg(a1, '1.1')).body.id; await t.api('POST', `/v1/admin/models/${m2}/decision`, { token: a2, body: { approve: true, reason: 'evaluation report reviewed' } }); await t.api('POST', '/v1/admin/model-workflows/face-check/deploy', { token: a1, body: { modelId: m2, reason: 'better recall in evaluation' } });
  assert.equal((await S.b5ModelPins.resolve('face-check')).version, '1.1'); const rb = await t.api('POST', '/v1/admin/model-workflows/face-check/rollback', { token: a1, body: { reason: 'false positives rose after release' } }); assert.equal(rb.status, 200, JSON.stringify(rb.body)); assert.equal(rb.body.restoredModelId, m1);
  assert.equal((await S.b5ModelPins.resolve('face-check')).version, '1.0'); assert.equal((await S.b5ModelRegistry.get(m2)).status, 'retired'); assert.equal((await t.api('POST', '/v1/admin/model-workflows/face-check/deploy', { token: a1, body: { modelId: m2, reason: 'trying the retired model again' } })).status, 400);
  const m3 = (await reg(a1, '1.2')).body.id; assert.equal((await t.api('POST', `/v1/admin/models/${m3}/decision`, { token: a2, body: { approve: false, reason: 'evaluation not representative' } })).body.decision, 'rejected'); assert.equal((await S.b5ModelRegistry.get(m3)).status, 'registered');
  assert.equal(await cnt(t, "SELECT COUNT(*) AS n FROM b5_model_deployments WHERE workflow='face-check'"), 3); assert.ok(await cnt(t, "SELECT COUNT(*) AS n FROM proctoring_audit_logs WHERE action IN ('model.register','model.approve','model.deploy','model.rollback')") >= 8);
  // thresholds
  const prop = (tok, value) => t.api('POST', '/v1/admin/thresholds', { token: tok, body: { ruleRef: 'face.absent.confidence', value, reason: 'tuning after pilot exam results' } });
  assert.equal((await prop(a1, 1.5)).status, 400); const p1 = (await prop(a1, 0.8)).body; assert.equal(p1.version, 1); assert.equal((await S.b5Thresholds.active('face.absent.confidence', 0.5)).value, 0.5, 'not active until approved');
  assert.equal((await t.api('POST', `/v1/admin/thresholds/${p1.id}/decision`, { token: a1, body: {} })).status, 403); assert.equal((await t.api('POST', `/v1/admin/thresholds/${p1.id}/decision`, { token: a2, body: {} })).body.status, 'active');
  const p2 = (await prop(a1, 0.9)).body; await t.api('POST', `/v1/admin/thresholds/${p2.id}/decision`, { token: a2, body: {} }); assert.deepEqual(await S.b5Thresholds.active('face.absent.confidence'), { value: 0.9, version: 2 });
  assert.deepEqual((await t.api('GET', '/v1/admin/thresholds/face.absent.confidence/history', { token: a1 })).body.versions.map((v) => [Number(v.version), v.status]), [[2, 'active'], [1, 'superseded']]); assert.equal((await t.api('POST', `/v1/admin/thresholds/${p2.id}/decision`, { token: a2, body: {} })).status, 409);
  const p3 = (await prop(a1, 0.1)).body; assert.equal((await t.api('POST', `/v1/admin/thresholds/${p3.id}/decision`, { token: a2, body: { approve: false } })).body.status, 'rejected'); assert.equal((await t.api('GET', '/v1/admin/thresholds/face.absent.confidence/active', { token: a1 })).body.value, 0.9);
  // kill switch
  await seedExam(t); const c = await startCandidate(t); const sess = (await t.ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0]; const enq = (d) => S.aiIsolation.enqueue(sess, d, { present: true });
  const off = await t.api('PUT', '/v1/admin/ai/kill-switches/face_presence', { token: a1, body: { disabled: true, reason: 'false positives in tonight exam' } }); assert.equal(off.status, 200);
  assert.equal((await t.api('PUT', '/v1/admin/ai/kill-switches/face_presence', { token: a1, body: { disabled: true, reason: 'x' } })).status, 400); assert.equal(await S.b5AiKillSwitch.isEnabled('face_presence'), false); assert.equal(await S.b5AiKillSwitch.isEnabled('head_pose'), true, 'other capabilities keep working');
  assert.deepEqual(await enq('face_presence'), { queued: false, reason: 'disabled_by_operator' }); assert.notEqual((await enq('head_pose')).reason, 'disabled_by_operator', 'a different detector is not affected');
  assert.equal((await c.live('PUT', '/v1/live/answers', { answers: [{ questionId: 'q1', value: 'A', clientRevision: 1, clientTs: t.clock.now() }] })).status < 500, true, 'the exam itself is unaffected');
  await t.api('PUT', '/v1/admin/ai/kill-switches/face_presence', { token: a1, body: { disabled: false, reason: 'false positives fixed by rollback' } }); assert.equal(await S.b5AiKillSwitch.isEnabled('face_presence'), true); assert.notEqual((await enq('face_presence')).reason, 'disabled_by_operator');
  await t.api('PUT', '/v1/admin/ai/kill-switches/all', { token: a1, body: { disabled: true, reason: 'pausing all advisory AI today' } }); assert.equal(await S.b5AiKillSwitch.isEnabled('head_pose'), false); assert.deepEqual(await enq('obstruction'), { queued: false, reason: 'disabled_by_operator' });
  assert.equal((await t.api('GET', '/v1/admin/ai/kill-switches', { token: a1 })).body.switches.length, 2); assert.equal(await cnt(t, "SELECT COUNT(*) AS n FROM proctoring_audit_logs WHERE action LIKE 'ai.kill_switch.%'"), 3);
});

test('access control sweep: every new route refuses missing credentials and a candidate token, and never answers with a server error (PRO-B5-API-017, AUT-022 evidence)', async (x) => {
  const t = await boot(); x.after(t.close); const cand = t.jwt('S1', 'candidate', { student_ref: 'S1' }); const b5 = t.ctx.routes.filter((r) => r.auth === 'jwt' && (r.path.startsWith('/v1/admin/') || /^\/v1\/incidents\/:iid\/(coi|reopen|decisions|reversals|checklist|closure-check)/.test(r.path)));
  assert.ok(b5.length >= 70, `expected the new admin routes, found ${b5.length}`); let n = 0;
  for (const r of b5) {
    if (n % 15 === 14) t.clock.advance(6000); // refill the per-address bucket: Batch 7 added enough routes to exhaust it in one sweep
    const p = r.path.replace(/:[A-Za-z]+/g, 'x1'); const bd = r.method === 'GET' ? {} : { body: {} }; const none = await t.api(r.method, p, bd); assert.ok([401, 429].includes(none.status), `${r.method} ${r.path} without credentials gave ${none.status}`);
    const c = await t.api(r.method, p, { token: cand, ...bd }); assert.ok([403, 401].includes(c.status), `${r.method} ${r.path} as candidate gave ${c.status}`); n++;
  }
  assert.equal(n, b5.length); const open = t.ctx.routes.filter((r) => r.auth === 'public').map((r) => r.path); assert.ok(open.includes('/livez') && open.includes('/readyz'));
  for (const p of ['/livez', '/readyz']) assert.ok(!JSON.stringify((await t.api('GET', p)).body).match(/postgres|password|secret|token/i), 'probes expose no internals');
});
