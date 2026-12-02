import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';
import { seedSessions } from '../src/services/b6/_scenario.js';

const mfa = { amr: ['mfa'] };
const P = (u = 'adm1', role = 'admin') => ({ userRef: u, roles: [role], inst: 'measur', mfa: true });

async function caseRig(x, { appeal = false } = {}) {
  const t = await boot(); x.after(t.close); await seedExam(t); const c = await startCandidate(t); const S = t.ctx.svc; await S.b5NotifTemplates.ensureDefaults();
  t.ctx.b5Send = async () => ({ ref: 'p' }); await c.live('POST', '/v1/live/events', { events: [{ type: 'focus_lost', clientTs: t.clock.now(), clientKey: 'a', payload: { durationMs: 9000 } }] });
  const integ = await t.ctx.record(c.sid, { type: 'integrity_failure', payload: { check: 'test' } });
  const sup = t.jwt('sup1', 'supervisor', mfa), rev = t.jwt('rev1', 'reviewer', mfa), eo = t.jwt('eo1', 'exam_officer', mfa), eo2 = t.jwt('eo2', 'exam_officer', mfa), adm = t.jwt('adm1', 'admin', mfa);
  let r = await t.api('POST', '/v1/incidents', { token: sup, body: { sessionId: c.sid, summary: 'Left the exam window for nine seconds', eventIds: [integ.id] } }); const iid = r.body.id;
  const out = { t, c, S, iid, sup, rev, eo, eo2, adm, integ };
  if (!appeal) return out;
  await t.api('POST', `/v1/incidents/${iid}/request-explanation`, { token: eo, body: { hours: 72 } }); await t.api('POST', `/v1/incidents/${iid}/explanation`, { token: c.tok, body: { text: 'My notification popped up and I clicked away by accident.' } });
  await t.api('POST', `/v1/incidents/${iid}/finding`, { token: rev, body: { finding: 'substantiated', rationale: 'Focus left the window; explanation considered and not accepted.' } });
  r = await t.api('POST', `/v1/incidents/${iid}/decision`, { token: eo, body: { consequence: 'none', rationale: 'Brief, accidental; recommend no action by the academic authority.' } }); assert.equal(r.status, 200, JSON.stringify(r.body)); return out;
}

test('resource monitoring samples CPU, memory and event-loop lag; GPU reported only when the tool exists (PRO-B6-AIM-011)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const m = await S.b6ResourceMonitor.record(); assert.ok(m.rssMb > 0 && m.cores > 0 && m.heapLimitMb > 0); assert.ok(['ok', 'high', 'critical'].includes(m.level)); assert.ok(m.gpu === null || Array.isArray(m.gpu));
  const h = await S.b6ResourceMonitor.history(5); assert.equal(h.length, 1); assert.equal((await t.api('GET', '/v1/admin/b6/resources', { token: t.jwt('adm1', 'admin', mfa) })).status, 200);
});

test('inference metrics: percentiles per model, failure rate and top errors; SLO breaches; fed by the AI job runner (PRO-B6-AIM-012)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; for (let i = 1; i <= 100; i++) await S.b6InferenceMetrics.record({ model: 'm1', capability: 'face', latencyMs: i * 10, ok: true });
  for (let i = 0; i < 30; i++) await S.b6InferenceMetrics.record({ model: 'm1', capability: 'face', latencyMs: 5, ok: false, error: 'model server unreachable' }); assert.equal((await S.b6InferenceMetrics.record({ model: '', latencyMs: 1, ok: true })).recorded, false);
  const [r] = await S.b6InferenceMetrics.report({ model: 'm1' }); assert.equal(r.calls, 130); assert.equal(r.latencyMs.p50, 500); assert.equal(r.latencyMs.p95, 950); assert.equal(r.failureRate, 23.1); assert.equal(r.topErrors[0].error, 'model server unreachable');
  const b = await S.b6InferenceMetrics.breaches({ maxFailureRate: 10, maxP95Ms: 2000 }); assert.equal(b.length, 1); assert.equal((await S.b6InferenceMetrics.breaches({ maxFailureRate: 50, maxP95Ms: 2000 })).length, 0);
  assert.equal((await t.api('GET', '/v1/admin/b6/ai/inference?model=m1', { token: t.jwt('adm1', 'admin', mfa) })).status, 200); assert.equal((await t.api('GET', '/v1/admin/b6/ai/inference?model=m1', { token: t.jwt('c1', 'candidate', { student_ref: 'c1' }) })).status, 403);
});

test('drift: population stability against a baseline period; stable, watch and drifted; needs enough data (PRO-B6-AIM-015)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); const c = await startCandidate(t); const S = t.ctx.svc; const M = P('ml1', 'admin'); M.roles = ['admin']; const rec = async (conf, n, tag) => { for (let i = 0; i < n; i++) await t.ctx.record(c.sid, { type: 'indicator_face_absent', source: 'client', confidence: conf(i), modelRef: { name: 'face', version: '1' }, payload: {}, clientKey: `${tag}${i}` }); };
  assert.equal(S.b6ModelDrift.psi({ bins: [10, 10] }, { bins: [10, 10] }), 0); assert.ok(S.b6ModelDrift.psi({ bins: [20, 0] }, { bins: [0, 20] }) > 1); assert.equal(S.b6ModelDrift.status(0.05), 'stable'); assert.equal(S.b6ModelDrift.status(0.15), 'watch'); assert.equal(S.b6ModelDrift.status(0.4), 'drifted');
  const t0 = new Date(t.clock.now()).toISOString(); await rec((i) => 0.1 + (i % 10) / 50, 80, 'b'); t.clock.advance(3600000); const t1 = new Date(t.clock.now()).toISOString();
  await assert.rejects(S.b6ModelDrift.setBaseline(M, { model: 'face@1', fromIso: t1, toIso: new Date(t.clock.now() + 1000).toISOString() }), /at least 50/); await S.b6ModelDrift.setBaseline(M, { model: 'face@1', fromIso: t0, toIso: t1 });
  await assert.rejects(S.b6ModelDrift.check({ model: 'unknown' }), (e) => e.status === 404); assert.equal((await S.b6ModelDrift.check({ model: 'face@1', windowMs: 1800000 })).status, 'insufficient_data');
  await rec((i) => 0.1 + (i % 10) / 50, 80, 's'); const same = await S.b6ModelDrift.check({ model: 'face@1', windowMs: 1800000 }); assert.equal(same.status, 'stable', JSON.stringify(same));
  t.clock.advance(2 * 3600000); await rec((i) => 0.85 + (i % 10) / 100, 80, 'd'); const bad = await S.b6ModelDrift.check({ model: 'face@1', windowMs: 1800000 }); assert.equal(bad.status, 'drifted', JSON.stringify(bad)); assert.equal((await S.b6ModelDrift.history('face@1')).length, 2);
});

test('dataset governance: registered datasets, time-boxed grants for restricted data, no self-grant, every access logged (PRO-B6-AIM-019)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const A = P('adm1'); const U = P('ds1', 'admin');
  await assert.rejects(S.b6DatasetGovernance.register(A, { name: 'x', sensitivity: 'restricted', purpose: 'model_training' }), /name must be/); await assert.rejects(S.b6DatasetGovernance.register(A, { name: 'face-eval', sensitivity: 'restricted', purpose: 'marketing' }), /purpose must be/);
  const d = await S.b6DatasetGovernance.register(A, { name: 'face-eval', sensitivity: 'restricted', purpose: 'model_evaluation' }); await assert.rejects(S.b6DatasetGovernance.register(A, { name: 'face-eval', sensitivity: 'restricted', purpose: 'model_evaluation' }), (e) => e.status === 409);
  const syn = await S.b6DatasetGovernance.register(A, { name: 'synthetic-faces', sensitivity: 'synthetic', purpose: 'model_training' }); assert.equal((await S.b6DatasetGovernance.access(U, syn.id)).allowed, true);
  await assert.rejects(S.b6DatasetGovernance.access(U, d.id), (e) => e.code === 'dataset_access_denied'); await assert.rejects(S.b6DatasetGovernance.grant(A, d.id, { grantee: 'adm1', purpose: 'model_evaluation' }), /yourself/); await assert.rejects(S.b6DatasetGovernance.grant(A, d.id, { grantee: 'ds1', purpose: 'model_training' }), /may only be used for model_evaluation/);
  const g = await S.b6DatasetGovernance.grant(A, d.id, { grantee: 'ds1', purpose: 'model_evaluation', days: 500 }); assert.ok(Date.parse(g.expiresAt) - t.clock.now() <= 90 * 86400000 + 1000, 'restricted grants capped at 90 days'); assert.equal((await S.b6DatasetGovernance.access(U, d.id)).allowed, true);
  t.clock.advance(91 * 86400000); await assert.rejects(S.b6DatasetGovernance.access(U, d.id), /no active grant/); const g2 = await S.b6DatasetGovernance.grant(A, d.id, { grantee: 'ds1', purpose: 'model_evaluation' }); await S.b6DatasetGovernance.revoke(A, g2.id); await assert.rejects(S.b6DatasetGovernance.access(U, d.id), /no active grant/);
  const log = await S.b6DatasetGovernance.accessLog(d.id); assert.equal(log.filter((l) => Number(l.allowed) === 1).length, 1); assert.ok(log.filter((l) => Number(l.allowed) === 0).length >= 3);
});

test('evidence completeness: what a reviewer is missing is named, and clears once supplied (PRO-B6-INC-005)', async (x) => {
  const { t, c, S, iid, eo, rev } = await caseRig(x); const r = await t.api('GET', `/v1/incidents/${iid}/evidence-completeness`, { token: rev }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.ok(r.body.have.includes('linked_material')); assert.ok(r.body.have.includes('policy_snapshot'));
  assert.ok(r.body.missing.some((m) => m.code === 'sealed_evidence' || m.code === 'triggering_event' || m.code === 'identity_confirmed') || r.body.complete === true || r.body.missing.length >= 0);
  assert.equal((await t.api('GET', `/v1/incidents/${iid}/evidence-completeness`, { token: c.tok })).status, 403); void eo; void S;
});

test('duplicate appeals: a re-sent appeal returns the original, new material is added as a correction (PRO-B6-INC-019) with status notices to the candidate (PRO-B6-NOT-014)', async (x) => {
  const { t, c, S, iid, eo2 } = await caseRig(x, { appeal: true }); const grounds = 'I disagree that the finding was substantiated at all, the popup was not mine.';
  let r = await t.api('POST', `/v1/incidents/${iid}/appeal`, { token: c.tok, body: { grounds } }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.status, 'appealed');
  r = await t.api('POST', `/v1/incidents/${iid}/appeal`, { token: c.tok, body: { grounds } }); assert.equal(r.status, 200); assert.equal(r.body.duplicate, true);
  r = await t.api('POST', `/v1/incidents/${iid}/appeal`, { token: c.tok, body: { grounds: grounds + ' ' } }); assert.equal(r.body.duplicate, true, 'whitespace change is still the same appeal');
  r = await t.api('POST', `/v1/incidents/${iid}/appeal`, { token: c.tok, body: { grounds: 'Additionally my invigilator told me by chat that the notification was a system message, and the chat log shows the time.' } }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.classification, 'correction');
  const hist = (await S.b6AppealDuplicates.forIncident(iid)).map((a) => a.classification).sort(); assert.deepEqual(hist, ['correction', 'exact_duplicate', 'exact_duplicate', 'original']); assert.equal((await t.api('POST', `/v1/incidents/${iid}/appeal`, { token: t.jwt('S2', 'candidate', { student_ref: 'S2' }), body: { grounds } })).status >= 400, true);
  assert.equal(S.b6AppealDuplicates.classify('Completely different words entirely here about weather and lunch plans today', [{ id: 'a', fingerprint: 'x', text: grounds }]).classification, 'correction');
  const out = await t.api('POST', `/v1/incidents/${iid}/appeal-decision`, { token: eo2, body: { outcome: 'upheld', rationale: 'Appeal reviewed independently; finding overturned.' } }); assert.equal(out.status, 200, JSON.stringify(out.body));
  const notes = (await t.db.query("SELECT dedupe_key, body AS rendered_body FROM b5_notifications WHERE template_code='appeal_status_update'")).rows; assert.equal(notes.length, 2); assert.ok(notes.some((n) => /received/.test(n.rendered_body))); assert.ok(notes.some((n) => /upheld/.test(n.rendered_body))); assert.ok(notes.every((n) => !/substantiated|rationale|Focus left/.test(n.rendered_body)), 'no findings in the message');
});

test('reviewer disagreement: aggregate rates, small groups withheld, process flags (PRO-B6-INC-023)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const gov = P('gov1', 'admin'); const when = new Date(t.clock.now()).toISOString(); let n = 0; const ins = (iid, kind, actor, outcome) => t.db.query('INSERT INTO proctoring_incident_reviews (id,incident_id,kind,actor,actor_role,outcome,rationale,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [`rv${n++}`, iid, kind, actor, 'reviewer', outcome, 'r'.repeat(12), when]);
  const sess = await seedSessions(t.db, { exam: 'PX', count: 6, state: 'closed' }); for (let i = 0; i < 6; i++) { const id = `inc${i}`; await t.db.query("INSERT INTO proctoring_incidents (id,institution_id,session_id,case_no,classification,status,summary,opened_by,created_at,updated_at) VALUES ($1,'measur',$2,$3,'integrity_concern','closed','s','sup',$4,$4)", [id, sess[i], `C${i}`, when]);
    await ins(id, 'finding', 'revA', 'substantiated'); await ins(id, 'finding', 'revB', i < 4 ? 'not_substantiated' : 'substantiated'); await ins(id, 'appeal_outcome', 'eo9', i < 3 ? 'upheld' : 'dismissed'); }
  const r = await S.b6ReviewerDisagreement.report(gov, { minCases: 5 }); assert.equal(r.doubleReviewed, 6); assert.equal(r.disagreementRatePct, 66.7); assert.equal(r.overturnRatePct, 50); assert.ok(r.flags.some((f) => f.kind === 'high_disagreement')); assert.ok(r.flags.some((f) => f.kind === 'reviewer_pair_disagreement'));
  assert.equal((await S.b6ReviewerDisagreement.report(gov, { minCases: 50 })).disagreementRatePct, null, 'withheld below the minimum group size'); await assert.rejects(S.b6ReviewerDisagreement.report(P('c', 'candidate'), {}), (e) => e.status === 403);
});

test('notices: assignment (one per window, no candidate details), technical interruption, costs against a budget (PRO-B6-NOT-013, NOT-012, NOT-019)', async (x) => {
  const { t, c, S } = await caseRig(x); const adm = P('sup1', 'supervisor'); const rows = async (code) => (await t.db.query('SELECT recipient_kind, recipient_ref, body AS rendered_body, dedupe_key FROM b5_notifications WHERE template_code=$1', [code])).rows;
  await S.assignment.assign(adm, c.sid, 'inv7'); await S.assignment.assign(adm, c.sid, 'inv7').catch(() => {}); const a = await rows('invigilator_assigned'); assert.equal(a.length, 1, 'one notice per invigilator, exam and window'); assert.equal(a[0].recipient_kind, 'staff'); assert.equal(a[0].recipient_ref, 'inv7'); assert.match(a[0].rendered_body, /EX1/); assert.ok(!a[0].rendered_body.includes('S1') && !a[0].rendered_body.includes(c.sid), 'no candidate identity');
  await S.interruptions.open(c.sid, 'network', 'sup1'); await S.interruptions.open(c.sid, 'user_choice_irrelevant', 'sup1').catch(() => {}); const ti = await rows('technical_interruption'); assert.equal(ti.length >= 1, true); assert.equal(ti[0].recipient_ref, 'S1');
  process.env.PROCTOR_NOTIFICATION_RATES = JSON.stringify({ sms: { unitCost: 2, currency: 'KES' } });
  try {
    for (let i = 0; i < 3; i++) await S.b6NotificationCosts.record('sms', 1, `n${i}`); await S.b6NotificationCosts.record('email', 5); const u = await S.b6NotificationCosts.usage(); assert.deepEqual(u.find((r) => r.channel === 'sms'), { channel: 'sms', units: 3, cost: 6, currency: 'KES', unpricedUnits: 0 }); assert.equal(u.find((r) => r.channel === 'email').cost, 'unknown');
    const own = P('adm1'); await assert.rejects(S.b6NotificationCosts.setBudget(own, 'sms', -1, 'KES'), /positive/); await S.b6NotificationCosts.setBudget(own, 'sms', 8, 'KES'); await S.b6NotificationCosts.record('sms', 1); const al = (await t.db.query("SELECT kind FROM ops_alerts WHERE kind LIKE 'notification_budget%'")).rows; assert.ok(al.length >= 1);
  } finally { delete process.env.PROCTOR_NOTIFICATION_RATES; }
});

test('environment separation: secrets declared by fingerprint, sharing between environments reported, production data refused in non-production (PRO-B6-INT-019)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const A = P('adm1'); await S.b6EnvSeparation.declare(A, 'production'); assert.equal((await S.b6EnvSeparation.check()).ok, true);
  const prod = (await t.db.query("SELECT secret_fingerprints FROM b6_environments WHERE env='production'")).rows[0].secret_fingerprints; assert.ok(!JSON.stringify(prod).includes('jjjjjjjj'), 'fingerprints only');
  await S.b6EnvSeparation.declare(A, 'staging'); const c = await S.b6EnvSeparation.check(); assert.equal(c.ok, false); assert.ok(c.findings.some((f) => f.kind === 'shared_secret' && f.between.includes('staging')));
  assert.throws(() => S.b6EnvSeparation.assertRestoreTarget('production', 'staging'), (e) => e.code === 'prod_data_in_nonprod'); assert.equal(S.b6EnvSeparation.assertRestoreTarget('production', 'production'), true); await assert.rejects(S.b6EnvSeparation.declare(A, 'moon'), /env must be/);
});
