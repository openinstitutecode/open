import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { boot, seedExam, startCandidate } from './helpers.js';
import { upload } from './b7-helpers.js';

const mfa = { amr: ['mfa'] };
const P = (u, role) => ({ userRef: u, roles: [role], inst: 'measur', mfa: true });
const adm = P('adm1', 'admin');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
async function withSession(x) { const t = await boot(); x.after(t.close); await seedExam(t); const c = await startCandidate(t); return { t, c, S: t.ctx.svc }; }


test('model provenance: the artefact on disk must hash to the registered value and the provenance record must be complete (PRO-B7-AIM-003)', async (x) => {
  const t = await boot(); x.after(t.close); const V = t.ctx.svc.b7ModelProvenanceCheck; const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mdl-')), 'm.bin'); fs.writeFileSync(f, 'weights-v1'); const ins = (id, hash, prov) => t.db.query("INSERT INTO b5_models (id,name,version,artifact_sha256,provenance,status,created_by,created_at) VALUES ($1,$2,'1',$3,$4,'registered','adm',$5)", [id, `m-${id}`, hash, JSON.stringify(prov), new Date().toISOString()]);
  await ins('m1', sha('weights-v1'), { source: 'internal', evaluationRef: 'eval-7' }); await ins('m2', sha('weights-v1'), { source: 'internal' }); const ok = await V.verifyFile(adm, 'm1', f); assert.equal(ok.verdict, 'verified'); assert.equal((await V.verifyFile(adm, 'm2', f)).verdict, 'hash_ok_provenance_incomplete');
  fs.writeFileSync(f, 'weights-TAMPERED'); const bad = await V.verifyFile(adm, 'm1', f); assert.equal(bad.match, false); assert.equal(bad.verdict, 'hash_mismatch'); await assert.rejects(V.verifyFile(adm, 'zzz', f), /No such model/); await assert.rejects(V.verifyFile(adm, 'm1', ''), /filePath required/); assert.equal(V.verifyBytes(sha('a'), Buffer.from('a')).match, true);
  await assert.rejects(V.verifyFile(P('s', 'support'), 'm1', f), /permitted/i);
});

test('inference request validation: capability, shape, size, finite numbers and id syntax are enforced before a model sees anything (PRO-B7-AIM-006)', async (x) => {
  const t = await boot(); x.after(t.close); const V = t.ctx.svc.b7InferenceValidation; const png = Buffer.alloc(1000, 1).toString('base64'); assert.equal(V.validate({ capability: 'face_presence', sessionId: 'abc-1', imageBase64: png, width: 320, height: 240 }).width, 320); assert.equal(V.validate({ capability: 'head_pose', sessionId: 's1', features: [0, 1, 2, 3, 4, 5] }).features.length, 6);
  const bad = (r, rx) => assert.throws(() => V.validate(r), rx); bad({ capability: 'mind_reading', sessionId: 's' }, /unknown capability/); bad({ capability: 'head_pose', sessionId: 'a b' }, /sessionId/); bad({ capability: 'head_pose', sessionId: 's', features: [1, 2] }, /list of 6/); bad({ capability: 'head_pose', sessionId: 's', features: [1, 2, 3, 4, 5, NaN] }, /finite/); bad({ capability: 'head_pose', sessionId: 's', features: [1, 2, 3, 4, 5, 1e9] }, /finite/);
  bad({ capability: 'face_presence', sessionId: 's', imageBase64: '***', width: 100, height: 100 }, /base64/); bad({ capability: 'face_presence', sessionId: 's', imageBase64: Buffer.alloc(300000).toString('base64'), width: 100, height: 100 }, /larger than/); bad({ capability: 'face_presence', sessionId: 's', imageBase64: png, width: 4000, height: 100 }, /width and height/); bad(null, /object/);
});

test('model health: probes with a deadline, state from recent results, three failures mean down and raise an alert (PRO-B7-AIM-010)', async (x) => {
  const t = await boot(); x.after(t.close); const H = t.ctx.svc.b7ModelHealth; let r = await H.check('face-v1', async () => 'ok'); assert.equal(r.ok, true); assert.equal(r.state, 'healthy'); r = await H.check('face-v1', async () => { throw new Error('boom'); }); assert.equal(r.state, 'degraded'); assert.equal(r.error, 'boom');
  await H.check('face-v1', async () => { throw new Error('boom'); }); r = await H.check('face-v1', async () => { throw new Error('boom'); }); assert.equal(r.state, 'down'); assert.equal(r.consecutiveFailures, 3); assert.equal((await t.db.query("SELECT COUNT(*) AS n FROM ops_alerts WHERE kind='model_down'")).rows[0].n > 0, true);
  const slow = await H.check('slow-v1', () => new Promise((res) => setTimeout(res, 400)), { timeoutMs: 50 }); assert.equal(slow.ok, false); assert.match(slow.error, /timed out/); assert.equal((await H.state('nobody')).state, 'unknown'); assert.equal((await H.overview()).length, 2); await assert.rejects(H.check('', async () => 1), /model required/); assert.equal((await H.purge(0)).purged >= 0, true);
});

test('calibration: expected calibration error and a reliability table from reviewer outcomes, with a minimum-sample caveat (PRO-B7-AIM-013)', async (x) => {
  const { t, c, S } = await withSession(x); const C = S.b7Calibration; const perfect = Array.from({ length: 100 }, (_, i) => ({ confidence: 0.9, correct: i < 90 })); assert.equal(C.ece(perfect).level, 'well_calibrated'); const over = Array.from({ length: 100 }, (_, i) => ({ confidence: 0.95, correct: i < 50 })); const o = C.ece(over); assert.equal(o.level, 'poorly_calibrated'); assert.equal(o.overconfident, 1); assert.equal(C.ece([]).level, 'no_data');
  const ins = (i, conf, status) => t.db.query("INSERT INTO proctoring_alerts (id,session_id,rule_id,dedupe_key,kind,severity,title,explanation,confidence,status,created_at) VALUES ($1,$2,'r1',$3,'ai_indicator','medium','t','e',$4,$5,$6)", [`al${i}`, c.sid, `d${i}`, conf, status, new Date().toISOString()]); for (let i = 0; i < 12; i++) await ins(i, 0.9, i < 4 ? 'investigate' : 'dismissed'); await ins(99, 0.5, 'open');
  const r = await C.evaluate(adm); assert.equal(r.samples, 12); assert.equal(r.sufficient, false); assert.match(r.note, /at least 30/); assert.ok(r.table[0].gap > 0.5); await assert.rejects(C.evaluate(P('s', 'support')), /permitted/i);
});

test('inference minimisation: only named outcome fields survive, raw media and embeddings are dropped, stored events are audited (PRO-B7-AIM-020)', async (x) => {
  const { S } = await withSession(x); const M = S.b7InferenceMinimization; const r = M.minimise('face_presence', { present: true, confidence: 0.93, faceCount: 1, imageBase64: 'AAAA', faceEmbedding: [0.1], note: 'x'.repeat(200) }); assert.deepEqual(r.kept, { present: true, confidence: 0.93, faceCount: 1 }); assert.deepEqual(r.dropped.sort(), ['faceEmbedding', 'imageBase64', 'note']);
  assert.equal(M.minimise('unknown_cap', { a: 1 }).unknownCapability, true); const a = await M.audit(adm); assert.equal(a.violations, 0); assert.equal(typeof a.examined, 'number'); await assert.rejects(M.audit(P('s', 'support')), /permitted/i);
});

test('provider fallback: first healthy provider answers, failures fall through, repeated failures open its circuit, total failure means human monitoring only (PRO-B7-AIM-021)', async (x) => {
  const t = await boot(); x.after(t.close); const F = t.ctx.svc.b7ProviderFallback; const bad = { name: 'primary', run: async () => { throw new Error('503'); } }; const good = { name: 'backup', run: async (i) => ({ face: i.n }) };
  let r = await F.run('face_presence', { n: 1 }, [bad, good]); assert.equal(r.provider, 'backup'); assert.equal(r.fallbackUsed, true); assert.equal(r.result.face, 1); await F.run('face_presence', { n: 2 }, [bad, good]); await F.run('face_presence', { n: 3 }, [bad, good]); assert.equal(F.circuitState().find((c) => c.name === 'primary').open, true);
  r = await F.run('face_presence', { n: 4 }, [bad, good]); assert.equal(r.tried[0].skipped, 'circuit_open'); r = await F.run('face_presence', {}, [{ name: 'x', run: async () => { throw new Error('a'); } }]); assert.equal(r.ok, false); assert.equal(r.humanMonitoringOnly, true); assert.ok((await F.usage()).length >= 2); await assert.rejects(F.run('c', {}, []), /providers required/);
});

test('inference prioritisation: live alerts run before review and batch work, queue is bounded, nothing starves (PRO-B7-AIM-023)', async (x) => {
  const t = await boot(); x.after(t.close); const Q = t.ctx.svc.b7InferencePriority; Q.configure({ limit: 1, maxQueue: 50 }); let release; const gate = new Promise((r) => { release = r; }); const order = []; const first = Q.submit('batch', async () => { await gate; order.push('first'); });
  const jobs = [Q.submit('batch', async () => order.push('batch')), Q.submit('review', async () => order.push('review')), Q.submit('live_alert', async () => order.push('live')), Q.submit('session', async () => order.push('session'))]; assert.equal(Q.stats().queued, 4); release(); await Promise.all([first, ...jobs]); assert.deepEqual(order, ['first', 'live', 'session', 'review', 'batch']); assert.throws(() => Q.submit('nope', async () => 1), /class must be/);
  Q.configure({ limit: 1, maxQueue: 2 }); let rel2; const g2 = new Promise((r) => { rel2 = r; }); const run = Q.submit('batch', async () => { await g2; }); const q1 = Q.submit('batch', async () => 1), q2 = Q.submit('batch', async () => 2); await assert.rejects(Q.submit('review', async () => 3), (e) => e.code === 'queue_full'); const live = Q.submit('live_alert', async () => 'live'); await assert.rejects(q2, (e) => e.code === 'preempted'); rel2(); assert.equal(await live, 'live'); await Promise.all([run, q1]); assert.ok(Q.stats().dropped >= 2);
});

test('AI cost attribution: usage per model, capability and exam priced from configured rates; unknown rates are flagged, not invented (PRO-B7-AIM-025)', async (x) => {
  const t = await boot(); x.after(t.close); const C = t.ctx.svc.b7AiCost; const prev = process.env.PROCTOR_AI_RATES; x.after(() => { if (prev === undefined) delete process.env.PROCTOR_AI_RATES; else process.env.PROCTOR_AI_RATES = prev; });
  delete process.env.PROCTOR_AI_RATES; assert.deepEqual(await C.record({ model: 'm1', capability: 'face_presence', examId: 'E1' }), { costMicro: 0, rateKnown: false }); process.env.PROCTOR_AI_RATES = JSON.stringify({ m1: { perCallMicro: 40, perUnitMicro: 2 }, default: { perCallMicro: 10 } });
  assert.equal((await C.record({ model: 'm1', capability: 'face_presence', examId: 'E1', units: 5 })).costMicro, 50); assert.equal((await C.record({ model: 'other', capability: 'audio_activity', examId: 'E2' })).costMicro, 10); const byExam = await C.report(adm, { by: 'exam' }); assert.equal(byExam.rows[0].key, 'E1'); assert.equal(byExam.total, 0.00006); assert.equal(byExam.ratesConfigured, true);
  assert.equal((await C.report(adm, { by: 'model' })).rows.length, 2); await assert.rejects(C.report(adm, { by: 'colour' }), /by must be/); await assert.rejects(C.record({ model: 'm' }), /required/); await assert.rejects(C.record({ model: 'm', capability: 'c', units: 0 }), /positive integer/);
});

test('model fairness: false-positive rates compared across groups, small groups reported but never judged, disparity flagged (PRO-B7-AIM-026)', async (x) => {
  const { t, c, S } = await withSession(x); const F = S.b7ModelFairness; const rows = [...Array.from({ length: 40 }, (_, i) => ({ group: 'a', falsePositive: i < 4 })), ...Array.from({ length: 40 }, (_, i) => ({ group: 'b', falsePositive: i < 20 })), ...Array.from({ length: 5 }, () => ({ group: 'tiny', falsePositive: true }))];
  const r = F.disparity(rows); assert.deepEqual(r.flagged, ['b']); assert.equal(r.groups.find((g) => g.group === 'tiny').judged, false); assert.equal(r.groups.find((g) => g.group === 'tiny').flagged, false); assert.equal(r.groups.find((g) => g.group === 'b').ratioToBest, 5); assert.equal(r.sufficientData, true); assert.equal(F.disparity(rows.slice(0, 40)).sufficientData, false);
  for (let i = 0; i < 3; i++) await t.db.query("INSERT INTO proctoring_alerts (id,session_id,rule_id,dedupe_key,kind,severity,title,explanation,confidence,status,created_at) VALUES ($1,$2,'r','d'||$1,'ai_indicator','low','t','e',0.8,$3,$4)", [`f${i}`, c.sid, i ? 'dismissed' : 'investigate', new Date().toISOString()]); const ev = await F.evaluate(adm); assert.equal(ev.byProfile.groups[0].reviewed, 3); assert.ok(ev.byAccommodation.groups.length >= 1); assert.match(ev.note, /Advisory/);
});

test('model error monitoring: a failure spike against the previous window and a high failure rate are flagged, top errors grouped (PRO-B7-AIM-027)', async (x) => {
  const t = await boot(); x.after(t.close); const E = t.ctx.svc.b7ModelErrors; const at = (ms) => new Date(t.clock.now() - ms).toISOString(); let n = 0; const call = (model, ok, ms, err = null) => t.db.query('INSERT INTO b6_inference_calls (id,model,capability,latency_ms,ok,error,at) VALUES ($1,$2,$3,10,$4,$5,$6)', [`c${++n}`, model, 'face_presence', ok ? 1 : 0, err, at(ms)]);
  for (let i = 0; i < 30; i++) await call('stable', i !== 0, 100000); for (let i = 0; i < 30; i++) await call('stable', i !== 0, 1000000); for (let i = 0; i < 30; i++) await call('spike', true, 1000000); for (let i = 0; i < 30; i++) await call('spike', i > 5, 100000, 'upstream 502'); for (let i = 0; i < 25; i++) await call('broken', false, 100000, 'oom');
  const d = await E.detect(); assert.deepEqual(d.map((m) => m.model).sort(), ['broken', 'spike']); assert.equal(d.find((m) => m.model === 'broken').reason, 'high_failure_rate'); assert.equal(d.find((m) => m.model === 'spike').reason, 'failure_spike'); assert.equal((await E.topErrors(adm, 'broken'))[0].error, 'oom'); assert.equal((await E.raise()).raised, 2);
  assert.equal((await t.api('GET', '/v1/admin/b7/ai/errors', { token: t.jwt('a', 'admin', mfa) })).body.spikes.length, 2);
});

test('structured logging: JSON lines with redaction, level filter, repeat suppression and a console adapter (PRO-B7-OBS-001)', async (x) => {
  const t = await boot(); x.after(t.close); const L = t.ctx.svc.b7Log; const lines = []; L.setSink((l) => lines.push(JSON.parse(l))); L.setLevel('info'); L.debug('hidden'); assert.equal(lines.length, 0); L.info('hello', { user: 'u1', password: 'hunter2', nested: { apiKey: 'k', ok: 1 }, auth: 'Bearer abcdefghijklmnop' }); assert.equal(lines[0].msg, 'hello'); assert.equal(lines[0].password, '[redacted]'); assert.equal(lines[0].nested.apiKey, '[redacted]'); assert.equal(lines[0].nested.ok, 1); assert.equal(lines[0].auth, '[redacted]');
  L.warn('same'); L.warn('same'); L.warn('same'); assert.equal(lines.filter((l) => l.msg === 'same').length, 1); t.clock.advance(2000); L.warn('same'); assert.equal(lines.at(-1).repeated, 2); assert.equal(lines.at(-1).level, 'warn'); assert.ok(lines[0].ts.startsWith('2026-11-02'));
  L.asConsole().error(new Error('kaboom')); assert.match(lines.at(-1).msg, /kaboom/); assert.throws(() => L.setLevel('loud'), /bad level/); assert.equal(L.redact('Bearer abcdefghijklmnopqrstuvwx'), '[redacted]'); assert.equal(L.log('nope', 'x'), null);
});

test('tracing: spans link parent to child, share a trace id, errors recorded, OTLP body built, export keeps spans until acknowledged (PRO-B7-OBS-003)', async (x) => {
  const t = await boot(); x.after(t.close); const T = t.ctx.svc.b7Tracing; t.ctx.b7Spans.length = 0; await T.span('outer', async ({ span, child }) => { await child('inner', async () => 1, { 'db.rows': 3 }); assert.equal(span.name, 'outer'); }); await assert.rejects(T.span('failing', async () => { throw new Error('x'); }), /x/);
  assert.equal(T.pending(), 3); const [inner, outer, failing] = t.ctx.b7Spans; assert.equal(inner.parentSpanId, outer.spanId); assert.equal(inner.traceId, outer.traceId); assert.notEqual(failing.traceId, outer.traceId); assert.equal(failing.status, 'error'); const body = T.toOtlp(); const sp = body.resourceSpans[0].scopeSpans[0].spans; assert.equal(sp.length, 3); assert.equal(sp[0].parentSpanId, outer.spanId); assert.equal(sp[0].attributes[0].value.intValue, '3'); assert.equal(sp[2].status.code, 2);
  assert.equal((await T.flush({ url: undefined })).reason, 'PROCTOR_OTLP_URL not set'); let sent; const down = await T.flush({ url: 'http://collector/v1/traces', fetchImpl: async () => ({ ok: false, status: 503 }) }); assert.equal(down.pending, 3); assert.match(down.error, /503/); const up = await T.flush({ url: 'http://collector/v1/traces', fetchImpl: async (u, o) => { sent = JSON.parse(o.body); return { ok: true, status: 200 }; } }); assert.equal(up.exported, 3); assert.equal(T.pending(), 0); assert.equal(sent.resourceSpans[0].resource.attributes[0].value.stringValue, 'measur-proctoring');
});

test('metrics: counters, gauges and histograms render in Prometheus format together with database gauges, served by the API (PRO-B7-OBS-004)', async (x) => {
  const { t, S } = await withSession(x); const M = S.b7Metrics; M.reset(); M.inc('proctor_http_requests_total', { route: '/v1/x', status: '200' }, 1, 'Requests'); M.inc('proctor_http_requests_total', { route: '/v1/x', status: '200' }, 2); M.set('proctor_test_gauge', {}, 7); M.observe('proctor_latency_ms', { route: 'a' }, 30); M.observe('proctor_latency_ms', { route: 'a' }, 700);
  const text = await M.render(); assert.match(text, /# TYPE proctor_http_requests_total counter/); assert.match(text, /proctor_http_requests_total\{route="\/v1\/x",status="200"\} 3/); assert.match(text, /proctor_latency_ms_bucket\{le="50",route="a"\} 1/); assert.match(text, /proctor_latency_ms_bucket\{le="\+Inf",route="a"\} 2/); assert.match(text, /proctor_latency_ms_sum\{route="a"\} 730/); assert.match(text, /proctor_sessions\{state="active"\} 1/); assert.match(text, /process_uptime_seconds/);
  assert.throws(() => M.inc('bad name'), /bad metric name/); assert.throws(() => M.set('proctor_http_requests_total', {}, 1), /is a counter/); const r = await t.api('GET', '/v1/admin/b7/metrics', { token: t.jwt('a', 'admin', mfa) }); assert.equal(r.status, 200); assert.match(String(r.raw ?? r.text ?? JSON.stringify(r.body)), /proctor_sessions/);
});

test('database pool observability: utilisation percentiles, share of samples with waiters and advice from recorded samples (PRO-B7-OBS-006)', async (x) => {
  const t = await boot(); x.after(t.close); const O = t.ctx.svc.b7PoolObservability; assert.equal((await O.report(adm)).samples, 0); const M = t.ctx.svc.b7PoolMonitor; for (const [tot, idle, wait] of [[2, 2, 0], [5, 1, 0], [10, 0, 3], [10, 0, 2], [3, 3, 0]]) { await M.sample({ total: tot, idle, waiting: wait, max: 10 }); t.clock.advance(1000); }
  const r = await O.report(adm); assert.equal(r.samples, 5); assert.equal(r.shareOfSamplesWithWaiters, 40); assert.equal(r.peakWaiting, 3); assert.equal(r.utilisationPercent.max, 100); assert.equal(r.sli, 60); assert.match(r.advice, /raise the pool size/); assert.ok(typeof O.gauges() === 'object');
});

test('upload failure monitoring: completion ratio, stalled uploads with progress, alert when many stall (PRO-B7-OBS-011)', async (x) => {
  const { t, c, S } = await withSession(x); await upload(c, Buffer.from(JSON.stringify({ a: 'x'.repeat(300) }))); const stuck = await upload(c, Buffer.from(JSON.stringify({ b: 'y'.repeat(400) })), { seal: false, partial: true }); let r = await S.b7UploadMonitoring.report(adm); assert.equal(r.started, 2); assert.equal(r.sealed, 1); assert.equal(r.stalled.length, 0);
  t.clock.advance(3600000); r = await S.b7UploadMonitoring.report(adm); assert.equal(r.stalled.length, 1); assert.equal(r.stalled[0].id, stuck); assert.ok(r.stalled[0].receivedPercent > 0 && r.stalled[0].receivedPercent < 100); assert.equal(r.stalledIncomplete, 1); assert.equal(r.completionPercent, 50); assert.equal(r.quarantined, 0); assert.equal((await t.api('GET', '/v1/admin/b7/uploads/report', { token: t.jwt('a', 'admin', mfa) })).status, 200);
});

test('notification failure monitoring: failure share per channel, oldest waiting message, top errors and alerts (PRO-B7-OBS-014)', async (x) => {
  const t = await boot(); x.after(t.close); const N = t.ctx.svc.b7NotificationMonitoring; const now = new Date(t.clock.now()).toISOString(); let i = 0; const ins = (channel, status, err = null, created = now) => t.db.query("INSERT INTO b5_notifications (id,dedupe_key,template_code,template_version,locale,recipient_ref,recipient_kind,purpose,channel,channels_tried,status,attempts,next_attempt_at,send_at,subject,body,consent,last_error,created_at,updated_at) VALUES ($1,$2,'t',1,'en','S1','candidate','operational',$3,'[]',$4,1,$6,$6,'s','b','{}',$5,$6,$6)", [`n${++i}`, `d${i}`, channel, status, err, created]);
  for (let k = 0; k < 8; k++) await ins('email', 'sent'); for (let k = 0; k < 4; k++) await ins('email', 'failed', 'SMTP 550 mailbox full'); await ins('sms', 'queued', null, new Date(t.clock.now() - 45 * 60000).toISOString());
  const r = await N.report(adm); const email = r.channels.find((c) => c.channel === 'email'); assert.equal(email.failurePercent, 33.3); assert.equal(r.oldestWaitingMinutes, 45); assert.equal(r.topErrors[0].count, 4); assert.deepEqual(r.alerts.map((a) => a.kind).sort(), ['channel_failing', 'oldest_waiting_too_long']); assert.equal(Number((await t.db.query("SELECT COUNT(*) AS n FROM ops_alerts WHERE kind LIKE 'notification_%'")).rows[0].n), 2);
});

test('security event monitoring: one view over anomalies, enumeration, break-glass, quarantine and incidents with a level (PRO-B7-OBS-016)', async (x) => {
  const t = await boot(); x.after(t.close); const E = t.ctx.svc.b7SecurityEvents; const now = new Date(t.clock.now()).toISOString(); let r = await E.summary(adm); assert.equal(r.level, 'none');
  await t.db.query("INSERT INTO b6_auth_anomalies (id,subject,kind,detail,at) VALUES ('a1','u1','new_country','{}',$1)", [now]); await t.db.query("INSERT INTO b6_enum_signals (id,subject,kind,detail,at) VALUES ('e1','10.0.0.1','sequential_ids','{}',$1)", [now]); r = await E.summary(adm); assert.equal(r.level, 'watch'); assert.equal(r.signals.authAnomalies, 1); assert.equal(r.topAuthAnomalies[0].kind, 'new_country');
  await t.db.query("INSERT INTO security_incidents (id,institution_id,kind,severity,status,summary,personal_data_involved,detected_at,timeline,reported_by) VALUES ('si9','measur','other','high','detected','x',0,$1,'[]','a')", [now]); r = await E.summary(adm); assert.equal(r.level, 'act'); assert.equal(r.signals.openSecurityIncidents, 1); await assert.rejects(E.summary(P('s', 'support')), /permitted/i);
});

test('service-level indicators and objectives: measured fractions with counts, error budgets, breaches and at-risk objectives (PRO-B7-OBS-017, PRO-B7-OBS-018)', async (x) => {
  const t = await boot(); x.after(t.close); const I = t.ctx.svc.b7Slis, O = t.ctx.svc.b7Slos; const now = new Date(t.clock.now()).toISOString(); assert.equal((await I.measure('availability')).value, null); let k = 0; for (const [st, n] of [['ok', 197], ['down', 3]]) for (let i = 0; i < n; i++) await t.db.query('INSERT INTO proctoring_service_health (id,service,status,detail,latency_ms,checked_at) VALUES ($1,$2,$3,$4,1,$5)', [`h${++k}`, 'api', st, '{}', now]);
  const a = await I.measure('availability'); assert.equal(a.value, 98.5); assert.equal(a.good, 197); assert.equal(a.total, 200); assert.equal((await I.measure('nope')), null); assert.equal(I.list().length, 7);
  assert.deepEqual(O.budget({ sli: 'availability', target: 99.5 }, a).status, 'breached'); assert.equal(O.budget({ sli: 'availability', target: 98.2 }, a).status, 'at_risk'); assert.equal(O.budget({ sli: 'availability', target: 90 }, a).status, 'met'); assert.equal(O.budget({ sli: 'availability', target: 99 }, { value: null }).status, 'no_data'); assert.equal(O.budget({ sli: 'api_latency_p95_ms', target: 800 }, { value: 900 }).status, 'breached');
  const ev = await O.evaluate(adm); assert.ok(ev.breached.includes('availability')); assert.equal(ev.objectives.find((o) => o.sli === 'submission_success').status, 'no_data'); await O.set(adm, 'availability', 97, 14); assert.equal((await O.evaluate(adm)).objectives.find((o) => o.sli === 'availability').status, 'met'); await assert.rejects(O.set(adm, 'bogus', 99), /unknown indicator/); await assert.rejects(O.set(adm, 'availability', 101), /out of range/); await assert.rejects(O.set(adm, 'availability', 99, 500), /windowDays/);
  assert.equal((await t.api('GET', '/v1/admin/b7/slos', { token: t.jwt('a', 'admin', mfa) })).status, 200);
});

test('alert escalation: levels fire when due, once each, acknowledgement stops them, severity from kind or detail, policy editable (PRO-B7-OBS-020)', async (x) => {
  const t = await boot(); x.after(t.close); const E = t.ctx.svc.b7AlertEscalation; const open = async (kind, key, detail = {}) => t.ctx.svc.opsAlerts.raise(kind, key, detail); await open('db_pool_possible_leak', 'database'); const ids = async () => (await t.db.query('SELECT id,kind FROM ops_alerts')).rows; assert.equal(E.severityOf({ kind: 'cache_miss', detail: '{}' }), 'medium'); assert.equal(E.severityOf({ kind: 'x', detail: JSON.stringify({ severity: 'low' }) }), 'low'); assert.equal(E.severityOf({ kind: 'upload_failures', detail: '{}' }), 'high');
  let r = await E.tick(); assert.equal(r.escalated.length, 0); await open('media_provider_outage', 'external'); r = await E.tick(); assert.equal(r.escalated.length, 1); assert.equal(r.escalated[0].severity, 'critical'); assert.equal(r.escalated[0].level, 1); r = await E.tick(); assert.equal(r.escalated.length, 0); t.clock.advance(20 * 60000); r = await E.tick(); assert.ok(r.escalated.some((e) => e.level === 2 && e.target === 'ops-secondary'));
  const crit = (await ids()).find((a) => a.kind === 'media_provider_outage'); await E.acknowledge(adm, crit.id); t.clock.advance(60 * 60000); r = await E.tick(); assert.equal(r.escalated.filter((e) => e.alertId === crit.id).length, 0); await E.setLevel(adm, 'low', 1, 5, 'night-owl'); assert.equal((await E.policy()).find((p) => p.severity === 'low').target, 'night-owl'); await assert.rejects(E.setLevel(adm, 'urgent', 1, 5, 'x'), /bad severity/); await assert.rejects(E.acknowledge(adm, 'nope'), /no such open alert/);
  assert.ok(Number((await t.db.query("SELECT COUNT(*) AS n FROM integration_outbox WHERE idempotency_key LIKE 'esc:%'")).rows[0].n) >= 3);
});

test('runbook registry: runbooks parsed from markdown, owners and reviews tracked, alert kinds mapped, gaps listed (PRO-B7-OBS-021)', async (x) => {
  const t = await boot(); x.after(t.close); const R = t.ctx.svc.b7Runbooks; const { parseRunbooks } = await import('../src/services/b7/PRO-B7-OBS-021.operational-runbook-registry.js'); const md = '# Runbook\n\n## Database down\n1. Check the pool\n2. Restart the primary\n\n## Empty one\nNothing here\n\n## Key lost\n- Stop the API\n- Restore the key store\n'; assert.deepEqual(parseRunbooks(md).map((r) => [r.title, r.steps.length]), [['Database down', 2], ['Key lost', 2]]);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rb-')), 'rb.md'); fs.writeFileSync(f, md); assert.equal((await R.importMarkdown(adm, f)).imported, 2); const list = await R.list(); assert.equal(list.length, 2);
  await R.upsert(adm, { code: 'RB-POOL', title: 'Pool exhaustion', triggerKind: 'db_pool_exhaustion', steps: ['Look at waiters', 'Raise the pool'], owner: 'ops-team' }); assert.equal((await R.forAlert('db_pool_exhaustion'))[0].steps.length, 2); await assert.rejects(R.upsert(adm, { code: 'x', title: 't', steps: ['a'] }), /code must be/); await assert.rejects(R.upsert(adm, { code: 'RB-BAD', title: 't', steps: [] }), /non-empty/);
  await t.ctx.svc.opsAlerts.raise('db_pool_exhaustion', 'database', {}); await t.ctx.svc.opsAlerts.raise('novel_failure', 'x', {}); let g = await R.gaps(); assert.ok(g.alertKindsWithoutRunbook.includes('novel_failure')); assert.ok(!g.alertKindsWithoutRunbook.includes('db_pool_exhaustion')); assert.ok(g.unowned.length >= 2); assert.ok(g.notReviewedRecently.includes('RB-POOL'));
  await R.markReviewed(adm, 'RB-POOL', { drilled: true }); g = await R.gaps(); assert.ok(!g.notReviewedRecently.includes('RB-POOL')); await assert.rejects(R.get('RB-NOPE'), /No such runbook/); t.clock.advance(200 * 86400000); assert.ok((await R.gaps()).notReviewedRecently.includes('RB-POOL'));
});
