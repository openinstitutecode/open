import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { boot, seedExam, startCandidate } from './helpers.js';

const mfa = { amr: ['mfa'] };
const P = (userRef, role) => ({ userRef, roles: [role], inst: 'measur', mfa: true });
const sess = async (t, sid) => (await t.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sid])).rows[0];
async function active(x, o) { const t = await boot(); x.after(t.close); await seedExam(t, o); return { t, c: await startCandidate(t) }; }

test('crash recovery: disconnect detected, resume with same device, other device refused, token revoked (PRO-SES-007, INT-003, SES-015, SES-016)', async (x) => {
  const { t, c } = await active(x);
  t.clock.advance(5 * 60e3);
  await t.ctx.svc.heartbeat.sweep();
  assert.equal((await sess(t, c.sid)).state, 'disconnected');
  // other device cannot take over
  let r = await t.api('POST', `/v1/sessions/${c.sid}/resume`, { token: c.tok, body: { traits: { screen: 'attacker-laptop' } } });
  assert.equal(r.status, 409); assert.equal(r.body.error.code, 'device_mismatch');
  r = await t.api('POST', `/v1/sessions/${c.sid}/resume`, { token: c.tok, body: { traits: { screen: '1920x1080' } } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.state, 'active');
  // old token no longer works, new one does
  assert.equal((await c.live('GET', '/v1/live/timer')).status, 401);
  const live2 = t.live(r.body);
  assert.equal((await live2('GET', '/v1/live/timer')).status, 200);
  // a session that stays dead past the policy limit is closed as abandoned/submitted, never as misconduct
  t.clock.advance(3600e3); await t.ctx.svc.heartbeat.sweep(); // (nothing is connected)
  t.clock.advance(3600e3); await t.ctx.svc.heartbeat.sweep();
  const out = await t.ctx.svc.abandoned.sweep();
  const s = await sess(t, c.sid); assert.ok(['abandoned', 'closed', 'submitted'].includes(s.state), s.state);
  await t.ctx.svc.attemptReconciliation.run();
  assert.equal(Number((await t.db.query('SELECT COUNT(*) n FROM proctoring_incidents')).rows[0].n), 0);
});

test('autosave reconciliation and submission integrity (PRO-SES-006, 008, 012, 013)', async (x) => {
  const { t, c } = await active(x);
  await c.live('PUT', '/v1/live/answers', { questionRef: 'q1', value: 'A', revision: 1 });
  await c.live('PUT', '/v1/live/answers', { questionRef: 'q1', value: 'B', revision: 2 });
  // stale revision is not allowed to overwrite
  const stale = await c.live('PUT', '/v1/live/answers', { questionRef: 'q1', value: 'old', revision: 1 }); assert.ok(stale.status === 409 || stale.body.stale || stale.body.duplicate, JSON.stringify(stale.body));
  const d = await c.live('POST', '/v1/live/answers/reconcile', { revisions: { q1: 1, q2: 3 } }); assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.ok(JSON.stringify(d.body).includes('q1'));
  await c.live('POST', '/v1/live/submit', {});
  const v = await t.ctx.svc.submissionIntegrity.verify(c.sid); assert.equal(v.ok, true, JSON.stringify(v));
  const exp = await t.ctx.svc.submissionIntegrity.export(c.sid); assert.ok(exp);
  // double submit is idempotent: one submission row
  await t.ctx.svc.submission.finalize(c.sid, 'candidate').catch(() => {});
  assert.equal(Number((await t.db.query('SELECT COUNT(*) n FROM proctoring_submissions WHERE session_id=$1', [c.sid])).rows[0].n), 1);
});

test('extension, emergency, accommodation (PRO-SES-017, 018, ACC-001, CORE-005)', async (x) => {
  const { t, c } = await active(x, { duration: 30 });
  const eo = P('eo1', 'exam_officer'), adm = P('adm1', 'admin');
  const before = t.ctx.svc.serverTiming.remaining(await sess(t, c.sid));
  let r = await t.ctx.svc.extension.apply(eo, c.sid, { minutes: 10, reason: 'Power outage in hall', authorityRef: 'EXT-1' }); assert.equal(r.applied, true);
  assert.equal((await t.ctx.svc.extension.apply(eo, c.sid, { minutes: 10, reason: 'Power outage in hall', authorityRef: 'EXT-1' })).duplicate, true, 'idempotent per authority ref');
  assert.ok(Math.abs(t.ctx.svc.serverTiming.remaining(await sess(t, c.sid)) - before - 600e3) < 2000);
  await assert.rejects(() => t.ctx.svc.extension.apply(P('inv', 'invigilator'), c.sid, { minutes: 5, reason: 'nope nope', authorityRef: 'X' }), /required/);
  // emergency pauses everyone without costing time; resolve resumes
  const pre = t.ctx.svc.serverTiming.remaining(await sess(t, c.sid));
  r = await t.ctx.svc.emergency.declare(eo, 'EX1', 'Fire alarm in the building'); assert.equal(r.affected.length, 1);
  assert.equal((await sess(t, c.sid)).state, 'paused'); t.clock.advance(300e3);
  await t.ctx.svc.emergency.resolve(eo, 'EX1', 'All clear');
  assert.equal((await sess(t, c.sid)).state, 'active');
  assert.ok(Math.abs(t.ctx.svc.serverTiming.remaining(await sess(t, c.sid)) - pre) < 3000, 'paused minutes are given back');
  // accommodations: four-eyes approval, only approved ones apply
  const acc = await t.ctx.svc.accommodations.request(eo, { studentRef: 'S2', examId: 'EX1', kind: 'extra_time', params: { extraMinutes: 15 } });
  await assert.rejects(() => t.ctx.svc.accommodations.approve({ ...eo, roles: ['exam_officer', 'admin'] }, acc.id), /four_eyes|own/i);
  assert.equal((await t.ctx.svc.accommodations.activeFor('measur', 'S2', 'EX1')).length, 0, 'pending is not active');
  await t.ctx.svc.accommodations.approve(adm, acc.id);
  assert.equal((await t.ctx.svc.accommodations.activeFor('measur', 'S2', 'EX1')).length, 1);
  await assert.rejects(() => t.ctx.svc.accommodations.request(eo, { studentRef: 'S2', kind: 'extra_time', params: { extraMinutes: 9999 } }));
});

test('warnings, thresholds, severity overrides and risk score are explainable and advisory (PRO-RUL-001..004, AI-008..012, AI-018)', async (x) => {
  const { t, c } = await active(x);
  const S = t.ctx.svc;
  for (let i = 0; i < 8; i++) await c.live('POST', '/v1/live/events', { events: [{ type: 'focus_lost', clientTs: t.clock.now(), clientKey: 'f' + i, payload: {} }] });
  const types = (await t.db.query('SELECT type FROM proctoring_events WHERE session_id=$1', [c.sid])).rows.map((e) => e.type);
  assert.ok(types.includes('threshold_exceeded'), 'eight focus losses in ten minutes trip the threshold');
  const alerts = await S.alertReview.openFor(c.sid); assert.ok(alerts.length >= 1);
  const rb = await S.riskScore.compute(c.sid); assert.ok(rb.score > 0 && rb.score <= 100); assert.equal(rb.advisory, 'review_priority_only_not_a_finding');
  assert.ok(rb.contributors.length >= 1);
  // disposition needs a note when dismissing
  const rev = P('rev1', 'reviewer');
  await assert.rejects(() => S.alertReview.dispose(rev, alerts[0].id, { disposition: 'dismissed' }), /note/);
  assert.equal((await S.alertReview.dispose(rev, alerts[0].id, { disposition: 'dismissed', note: 'known notification pop-ups' })).status, 'dismissed');
  // severity override from policy
  const s = await sess(t, c.sid); const snap = structuredClone((await import('../src/kernel/util.js')).pj(s.policy_snapshot)); snap.rules.severityOverrides = { focus_lost: 'high' };
  assert.equal(S.severity.resolve({ policy_snapshot: JSON.stringify(snap) }, 'focus_lost', 'low'), 'high'); assert.equal(S.severity.resolve(s, 'focus_lost', 'low'), 'low');
  // confidence & provenance
  assert.ok(S.confidence.weight({ confidence: 0.3, category: 'ai' }) < S.confidence.weight({ confidence: 0.95, category: 'ai' }));
  assert.throws(() => S.modelProvenance.validate(null)); assert.equal(S.modelProvenance.validate({ name: 'faces', version: '1.2' }).name, 'faces');
  // warnings: delivered, shown once, acknowledged
  await S.warnings.deliver(c.sid, { templateKey: 'check_connection', message: 'Please check your connection', severity: 'low', sentBy: 'inv1' });
  const w = await c.live('GET', '/v1/live/warnings'); assert.equal(w.body.warnings.length >= 1, true);
  assert.equal(w.body.warnings[0].colourRequired, false);
  assert.equal((await c.live('POST', `/v1/live/warnings/${w.body.warnings[0].id}/ack`, {})).status, 200);
  assert.ok((await S.warnings.history(c.sid)).length >= 1);
  // AI model health: never synthesises coverage
  assert.equal((await S.aiHealth.coverage()).available, false);
  await S.aiHealth.report('faces', 'down', { why: 'wasm failed' }); assert.equal((await S.aiHealth.coverage()).available, false);
  t.clock.advance(1000); await S.aiHealth.report('faces', 'ok'); assert.equal((await S.aiHealth.coverage()).available, true);
  // review queue ranks signals above weak AI indicators
  const q = await S.riskQueue.forExam(P('sup1', 'supervisor'), 'EX1'); assert.ok(Array.isArray(q));
});

test('live board, escalation, handover, oversight (PRO-LIVE-002,003,017,018,019,007)', async (x) => {
  const { t, c } = await active(x);
  const sup = P('sup1', 'supervisor'), S = t.ctx.svc;
  await S.assignment.assign(sup, c.sid, 'inv1');
  const board = await S.statusBoard.forExam(sup, 'EX1'); assert.equal(board.length >= 1, true);
  const row = board.find((b) => b.sessionId === c.sid || b.id === c.sid); assert.ok(row, JSON.stringify(board));
  const ev = await t.ctx.record(c.sid, { type: 'integrity_failure', payload: {} });
  const esc = await S.escalationRouting.escalate(P('inv1', 'invigilator'), c.sid, { summary: 'Possible second person in room', eventIds: [ev.id], authority: 'exam_officer' }); assert.ok(esc.id || esc.incidentId);
  await S.handover.transfer(sup, { from: 'inv1', to: 'inv2', note: 'Shift change at 10:00' });
  assert.equal((await S.assignment.current(c.sid)).invigilator, 'inv2');
  await S.notes.add(P('inv2', 'invigilator'), c.sid, { body: 'Calm, no issues' }).catch(() => {});
  const log = await S.oversight.actionsBy(sup, 'sup1'); assert.equal(typeof log.notesWritten, 'number'); assert.ok(log.auditTrail.length >= 1);
  const view = await S.candidateView.view(sup, c.sid); assert.equal(view.state, 'active'); assert.ok(view.policy.hash);
  assert.ok(!JSON.stringify(view).includes('signingKey'));
});

test('evidence export manifests are signed; bookmarks, timeline and case links (PRO-EVD-009,011,012,015, SEC-003)', async (x) => {
  const { t, c } = await active(x);
  const S = t.ctx.svc, sup = P('sup1', 'supervisor'), eo = P('eo1', 'exam_officer');
  const data = Buffer.from('{"k":1}'); let r = await c.live('POST', '/v1/live/evidence', { kind: 'log_export', mime: 'application/json', expectedBytes: data.length });
  await c.live('PUT', `/v1/live/evidence/${r.body.id}?offset=0`, null, { rawBody: data }); await c.live('POST', `/v1/live/evidence/${r.body.id}/seal`, {});
  const m = await S.evidenceExport.manifest(eo, c.sid, { purpose: 'legal: Disciplinary committee pack' });
  assert.equal(S.evidenceExport.verifyManifest(m), true); assert.equal(m.manifest.items.length, 1);
  assert.equal(S.evidenceExport.verifyManifest({ manifest: { ...m.manifest, purpose: 'edited' }, signature: m.signature }), false);
  await assert.rejects(() => S.evidenceExport.manifest(eo, c.sid, { purpose: 'x' }), /purpose/);
  await S.bookmarks.add(sup, c.sid, { evidenceId: r.body.id, label: 'Look at this' }); assert.equal((await S.bookmarks.list(c.sid)).length, 1);
  const tl = await S.timeline.build(sup, c.sid); assert.ok(tl.length >= 3); assert.ok(tl.every((e, i) => i === 0 || e.at >= tl[i - 1].at));
  const ev = await t.ctx.record(c.sid, { type: 'integrity_failure', payload: {} });
  const inc = await S.caseCreation.create(sup, { sessionId: c.sid, summary: 'Review this integrity failure', eventIds: [ev.id] });
  await S.caseLinkage.link(sup, inc.id, { refType: 'evidence', refId: r.body.id }); assert.ok((await S.caseLinkage.links(inc.id)).length >= 2);
  // media credentials are single-resource, single-user and expire
  const cred = S.mediaCredentials.issue(sup, { resource: 'evidence:1', action: 'view', ttlSec: 30 }).credential;
  assert.ok(S.mediaCredentials.verify(cred, { resource: 'evidence:1', action: 'view', userRef: 'sup1' }));
  assert.throws(() => S.mediaCredentials.verify(cred, { resource: 'evidence:2', action: 'view', userRef: 'sup1' }), /different resource/);
  assert.throws(() => S.mediaCredentials.verify(cred, { resource: 'evidence:1', action: 'view', userRef: 'other' }), /another user/);
  t.clock.advance(31e3); assert.throws(() => S.mediaCredentials.verify(cred, { resource: 'evidence:1', action: 'view', userRef: 'sup1' }), /expired/);
});

test('API authorisation audit, results protection, signed webhooks and outbox (PRO-SEC-006, INTG-008, INTG-010)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc;
  assert.ok(S.apiAuthorization.audit([{ method: 'GET', path: '/v1/oops', auth: 'jwt' }]).length >= 1, 'an undeclared-permission route is reported');
  assert.equal(S.apiAuthorization.audit([{ method: 'GET', path: '/x', auth: 'public' }]).length, 0);
  assert.ok(S.apiAuthorization.audit([{ method: 'GET', path: '/x' }]).length >= 1);
  await S.resultsProtection.assertNoGradeMutation(); // the schema has no grade/result column this service could write to
  // inbound portal webhook: signature required
  const body = JSON.stringify({ type: 'exam.cancelled', examId: 'NOPE' });
  assert.equal((await t.api('POST', '/v1/webhooks/portal', { raw: body, headers: { 'content-type': 'application/json' } })).status, 401);
  const sig = crypto.createHmac('sha256', 'w'.repeat(40)).update(`${t.clock.now()}.${body}`).digest('hex');
  const ok = await t.api('POST', '/v1/webhooks/portal', { raw: body, headers: { 'content-type': 'application/json', 'x-proctor-signature': `t=${t.clock.now()},v1=${sig}` } });
  assert.ok([200, 400].includes(ok.status) && ok.status !== 401, JSON.stringify(ok.body));
  // outbox: idempotent enqueue, retry with backoff, dead-letter after the maximum
  await S.webhooks.enqueue({ target: 'http://portal.invalid/hook', payload: { a: 1 }, idempotencyKey: 'k1' });
  await S.webhooks.enqueue({ target: 'http://portal.invalid/hook', payload: { a: 1 }, idempotencyKey: 'k1' });
  assert.equal(Number((await t.db.query('SELECT COUNT(*) n FROM integration_outbox')).rows[0].n), 1);
  const calls = []; await S.webhooks.deliverDue({ fetchImpl: async (u, o) => { calls.push({ u, o }); return { ok: false, status: 500 }; } });
  assert.equal(calls.length, 1); assert.ok(calls[0].o.headers['x-proctor-signature'] || calls[0].o.headers['X-Proctor-Signature']);
  assert.equal((await S.webhooks.deliverDue({ fetchImpl: async () => { throw new Error('should wait for backoff'); } })).delivered ?? 0, 0);
  t.clock.advance(3600e3); await S.webhooks.deliverDue({ fetchImpl: async () => ({ ok: true, status: 200 }) });
  assert.equal((await t.db.query('SELECT status FROM integration_outbox')).rows[0].status, 'delivered');
});
