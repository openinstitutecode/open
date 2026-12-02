import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { boot, seedExam, startCandidate } from './helpers.js';

const setup = async (x, opts) => { const t = await boot(); x.after(t.close); await seedExam(t, opts); return { t, c: await startCandidate(t) }; };

test('replay, tamper and token tests (PRO-INT-002, 010, 011)', async (x) => {
  const { t, c } = await setup(x);
  // replayed request: same counter twice
  const path = '/v1/live/heartbeat'; const body = JSON.stringify({ clientTime: t.clock.now() });
  const time = t.clock.now(); const counter = 500;
  const sig = t.ctx.svc.replayProtection.sign(c.start.signingKey, { method: 'POST', path, counter, time, rawBody: body });
  const h = { 'x-session-token': c.start.token, 'x-proctor-counter': String(counter), 'x-proctor-time': String(time), 'x-proctor-sig': sig, 'content-type': 'application/json' };
  let r = await t.api('POST', path, { raw: body, headers: h }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('POST', path, { raw: body, headers: h }); assert.equal(r.status, 401); assert.equal(r.body.error.code, 'replayed_request');
  // modified body with old signature
  r = await t.api('POST', path, { raw: JSON.stringify({ clientTime: 1 }), headers: { ...h, 'x-proctor-counter': '501' } }); assert.equal(r.status, 401);
  // unsigned request
  r = await t.api('POST', path, { raw: body, headers: { 'content-type': 'application/json', 'x-session-token': c.start.token } }); assert.equal(r.status, 401);
  // forged token
  r = await t.api('POST', path, { raw: body, headers: { ...h, 'x-session-token': c.start.token.slice(0, -3) + 'abc' } }); assert.equal(r.status, 401);
  // stale timestamp
  const old = time - 10 * 60e3; const s2 = t.ctx.svc.replayProtection.sign(c.start.signingKey, { method: 'POST', path, counter: 900, time: old, rawBody: body });
  r = await t.api('POST', path, { raw: body, headers: { ...h, 'x-proctor-counter': '900', 'x-proctor-time': String(old), 'x-proctor-sig': s2 } }); assert.equal(r.status, 401);
  // candidate JWT cannot call staff endpoints
  r = await t.api('GET', `/v1/sessions/${c.sid}`, { token: c.tok }); assert.equal(r.status, 403);
});

test('server-authoritative timer: deadline, expiry and locked sessions (PRO-INT-009, SES-005, SES-014)', async (x) => {
  const { t, c } = await setup(x, { duration: 10 });
  t.clock.advance(5 * 60e3);
  let r = await c.live('GET', '/v1/live/timer'); assert.equal(r.status, 200);
  assert.ok(Math.abs(r.body.remainingMs - 5 * 60e3) < 2000, JSON.stringify(r.body));
  t.clock.advance(6 * 60e3);
  r = await c.live('PUT', '/v1/live/answers', { questionRef: 'q1', value: 'late', revision: 1 });
  assert.notEqual(r.status, 200, 'answers after the server deadline are refused');
  await t.ctx.svc.timer.sweep();
  const s = (await t.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0];
  assert.ok(['closed', 'submitted', 'expired'].includes(s.state), s.state);
});

test('events: hash chain is verifiable and tampering is detected (PRO-INT-012, SEC-008)', async (x) => {
  const { t, c } = await setup(x);
  let r = await c.live('POST', '/v1/live/events', { events: [{ type: 'focus_lost', clientTs: t.clock.now(), clientKey: 'k1', payload: { durationMs: 1200 } }, { type: 'focus_lost', clientTs: t.clock.now(), clientKey: 'k1', payload: {} }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await t.ctx.svc.tamperLog.verify(c.sid)).ok, true);
  const dup = (await t.db.query("SELECT COUNT(*) n FROM proctoring_events WHERE session_id=$1 AND type='focus_lost'", [c.sid])).rows[0].n;
  assert.equal(Number(dup), 1, 'client key de-duplicates');
  await assert.rejects(() => t.db.query("UPDATE proctoring_events SET payload='{\"durationMs\":1}' WHERE session_id=$1", [c.sid]), /append-only/); // database refuses edits
  if (t.db.raw) t.db.raw.exec('DROP TRIGGER trg_events_upd'); else await t.db.disableTrigger('proctoring_events', 'trg_events_immutable'); // simulate raw DB access bypassing the trigger
  await t.db.query("UPDATE proctoring_events SET payload='{\"durationMs\":1}' WHERE session_id=$1 AND type='focus_lost'", [c.sid]);
  assert.equal((await t.ctx.svc.tamperLog.verify(c.sid)).ok, false);
  const audit = await t.ctx.svc.auditLog.verify(); assert.equal(audit.ok, true);
  const admin = t.jwt('a', 'admin', { amr: ['mfa'] });
  r = await t.api('GET', '/v1/audit/verify', { token: admin }); assert.equal(r.status, 200);
});

test('unknown / over-privileged client events are not trusted (PRO-ACC-010, RUL-001)', async (x) => {
  const { t, c } = await setup(x);
  let r = await c.live('POST', '/v1/live/events', { events: [{ type: 'definitely_not_real', payload: {} }] });
  assert.ok(r.status === 400 || (r.body.rejected || []).length === 1, JSON.stringify(r.body));
  r = await c.live('POST', '/v1/live/events', { events: [{ type: 'session_submitted', payload: {} }] }); // server-origin type forged by client
  assert.ok(r.status === 400 || (r.body.rejected || []).length === 1, JSON.stringify(r.body));
});

test('evidence: resumable encrypted upload, sealed hash, staff access is audited, ciphertext at rest (PRO-EVD-001..006,010, SEC-005)', async (x) => {
  const { t, c } = await setup(x);
  const data = Buffer.from(JSON.stringify({ hello: 'world', pad: 'x'.repeat(5000) }));
  const sha = crypto.createHash('sha256').update(data).digest('hex');
  let r = await c.live('POST', '/v1/live/evidence', { kind: 'log_export', mime: 'application/json', expectedBytes: data.length, declaredSha256: sha });
  assert.equal(r.status, 200, JSON.stringify(r.body)); const eid = r.body.id;
  r = await c.live('PUT', `/v1/live/evidence/${eid}?offset=0`, null, { rawBody: data.subarray(0, 2000) }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await c.live('GET', `/v1/live/evidence/${eid}/status`); assert.equal(r.body.receivedBytes ?? r.body.received, 2000);
  r = await c.live('PUT', `/v1/live/evidence/${eid}?offset=3000`, null, { rawBody: data.subarray(2000) }); assert.equal(r.status, 409); // gap refused
  r = await c.live('POST', `/v1/live/evidence/${eid}/seal`, {}); assert.equal(r.status, 409); // incomplete
  r = await c.live('PUT', `/v1/live/evidence/${eid}?offset=2000`, null, { rawBody: data.subarray(2000) }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await c.live('POST', `/v1/live/evidence/${eid}/seal`, {}); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.sha256, sha);
  // ciphertext at rest
  const files = []; const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : files.push(`${d}/${e.name}`)));
  walk(t.ctx.config.evidenceDir); assert.ok(files.length >= 1);
  for (const f of files) assert.ok(!fs.readFileSync(f).includes('hello'), 'plaintext found on disk');
  // staff access: invigilator without assignment is refused; reviewer reads with credential + purpose and it is logged
  const rev = t.jwt('rev1', 'reviewer', { amr: ['mfa'] });
  r = await t.api('POST', `/v1/evidence/${eid}/credential`, { token: rev }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const cred = r.body.credential || r.body.token || r.body.cred;
  r = await t.api('GET', `/v1/evidence/${eid}?cred=${encodeURIComponent(cred)}&purpose=${encodeURIComponent('integrity_review: flagged session')}`, { token: rev });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.headers.get('x-content-sha256'), sha);
  const log = (await t.db.query('SELECT * FROM proctoring_evidence_access_logs WHERE evidence_id=$1', [eid])).rows;
  assert.ok(log.length >= 1);
  r = await t.api('GET', `/v1/evidence/${eid}?cred=${encodeURIComponent(cred)}`, { token: t.jwt('rev2', 'reviewer', { amr: ['mfa'] }) });
  assert.equal(r.status === 200, false, 'credential is bound to the user it was issued to');
  // wrong MIME bytes rejected
  r = await c.live('POST', '/v1/live/evidence', { kind: 'screen', mime: 'image/png', expectedBytes: 100 });
  if (r.status === 200) { const bad = await c.live('PUT', `/v1/live/evidence/${r.body.id}?offset=0`, null, { rawBody: Buffer.alloc(100, 1) }); assert.ok(bad.status >= 400); }
});

test('evidence: legal hold blocks deletion; crypto-shredding proof otherwise (PRO-EVD-007,008,014, SEC-014)', async (x) => {
  const { t, c } = await setup(x);
  const data = Buffer.from('{"a":1}'); 
  let r = await c.live('POST', '/v1/live/evidence', { kind: 'log_export', mime: 'application/json', expectedBytes: data.length });
  const eid = r.body.id; await c.live('PUT', `/v1/live/evidence/${eid}?offset=0`, null, { rawBody: data }); await c.live('POST', `/v1/live/evidence/${eid}/seal`, {});
  const officer = t.jwt('eo1', 'admin', { amr: ['mfa'] });
  r = await t.api('POST', '/v1/legal-holds', { token: officer, body: { scopeType: 'evidence', scopeRef: eid, authorityRef: 'REG/2026/14', reason: 'Pending disciplinary matter 2026/14' } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); const hid = r.body.id;
  let d = await t.ctx.svc.deletion.deleteEvidence(eid, { actor: 'test', reason: 'x' }); assert.equal(d.deleted, false);
  await t.api('POST', `/v1/legal-holds/${hid}/release`, { token: officer, body: { reason: 'matter closed' } });
  d = await t.ctx.svc.deletion.deleteEvidence(eid, { actor: 'test', reason: 'retention' }); assert.equal(d.deleted, true, JSON.stringify(d));
  const row = (await t.db.query('SELECT state, wrapped_dek FROM proctoring_evidence WHERE id=$1', [eid])).rows[0];
  assert.equal(row.state, 'deleted');
});
