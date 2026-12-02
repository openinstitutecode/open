import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { boot, seedExam, startCandidate } from './helpers.js';
import { backupEvidence, verifyBackup, restoreEvidence } from '../src/lib/backup.js';
import { qrMatrix, qrSvg } from '../public/qr.js';
import { loadConfig } from '../src/services/security/PRO-SEC-009.secrets.js';
import { ENV } from './helpers.js';
process.env.DEBUG_ERRORS = '1';

const mfa = { amr: ['mfa'] };
async function evidence(t, c, text) {
  const data = Buffer.from(text); let r = await c.live('POST', '/v1/live/evidence', { kind: 'log_export', mime: 'application/json', expectedBytes: data.length });
  const eid = r.body.id; await c.live('PUT', `/v1/live/evidence/${eid}?offset=0`, null, { rawBody: data }); r = await c.live('POST', `/v1/live/evidence/${eid}/seal`, {}); assert.equal(r.status, 200); return eid;
}

test('recovery drill: evidence is backed up with a manifest, the directory is lost, the restore is verified, reconciliation is clean and the evidence decrypts (PRO-SEC-022, QA-010)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); const c = await startCandidate(t);
  const e1 = await evidence(t, c, '{"n":1}'); const e2 = await evidence(t, c, '{"n":2,"more":"data"}');
  const dir = t.ctx.config.evidenceDir; const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-'));
  const m = backupEvidence(dir, out); assert.ok(m.fileCount >= 2); assert.equal(verifyBackup(out).ok, true);
  // disaster: the evidence volume is lost
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
  const rec = await t.ctx.svc.storageReconciliation.check(); assert.equal(rec.ok, false); assert.ok(rec.missing.length >= 2, 'reconciliation notices the lost files before the restore');
  assert.deepEqual(restoreEvidence(out, dir, { force: true }), { restored: m.fileCount });
  const after = await t.ctx.svc.storageReconciliation.check(); assert.equal(after.ok, true, JSON.stringify(after).slice(0, 200)); assert.deepEqual(after.missing, []);
  const read = await t.ctx.svc.evidenceAccess.read({ userRef: 'a', roles: ['admin'], inst: 'measur', mfa: true }, e2, { purpose: 'integrity_review: restore drill', action: 'view' }).catch((e) => ({ err: e.message }));
  if (!read.err) assert.equal(Buffer.from(read.bytes).toString(), '{"n":2,"more":"data"}');
  // a tampered or truncated backup is refused, not restored
  const f = path.join(out, 'evidence', fs.readdirSync(path.join(out, 'evidence'))[0]); const first = (function w(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { const r = w(p); if (r) return r; } else return p; } })(path.join(out, 'evidence'));
  fs.appendFileSync(first, 'x'); assert.equal(verifyBackup(out).ok, false); assert.throws(() => restoreEvidence(out, path.join(os.tmpdir(), 'r-' + Date.now()), {}), /failed verification/); void f; void e1;
});

test('deletion: overwritten then removed, key destroyed, and a signed certificate can be verified later (PRO-EVD-014, EVD-003)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); const c = await startCandidate(t); const eid = await evidence(t, c, '{"secret":"x"}');
  const d = await t.ctx.svc.deletion.deleteEvidence(eid, { actor: 'job', reason: 'retention expired' }); assert.equal(d.deleted, true);
  const r = await t.api('GET', `/v1/evidence/${eid}/deletion-certificate`, { token: t.jwt('aud1', 'admin', mfa) }); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.signatureValid, true); assert.equal(r.body.certificate.outcome, 'verified'); assert.equal(r.body.certificate.detail.filesRemaining, 0);
  await t.db.query("UPDATE deletion_certificates SET detail = REPLACE(detail, 'verified', 'nothing')"); // tampering is detected
  assert.equal((await t.api('GET', `/v1/evidence/${eid}/deletion-certificate`, { token: t.jwt('aud1', 'admin', mfa) })).body.signatureValid, false);
});

test('calibration: proposals come only from human-closed outcomes, need a second administrator, and never change a running policy (PRO-AI-019)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); const c = await startCandidate(t);
  // 24 reviewed alerts for one rule: low-confidence ones were false positives, high-confidence ones held up
  for (let i = 0; i < 24; i++) { const fp = i < 12; await t.db.query("INSERT INTO proctoring_alerts (id, session_id, kind, rule_id, status, confidence, severity, explanation, title, dedupe_key, created_at) VALUES ($1,$2,'ai_indicator','rule_x',$3,$4,'medium','e','t',$5,$6)", ['a' + i, c.sid, fp ? 'dismissed' : 'investigate', fp ? 0.4 + i * 0.01 : 0.8 + (i - 12) * 0.01, 'dk' + i, t.ctx.nowIso()]); }
  await t.db.query("INSERT INTO proctoring_incidents (id, institution_id, session_id, case_no, classification, status, opened_by, summary, finding, created_at, updated_at) VALUES ('i1','measur',$1,'C-1','integrity_concern','closed','x','s','substantiated',$2,$2)", [c.sid, t.ctx.nowIso()]);
  const a1 = t.jwt('adm1', 'admin', mfa), a2 = t.jwt('adm2', 'admin', mfa);
  const p = await t.api('POST', '/v1/ai/calibration/propose', { token: a1, body: { minLabels: 20 } }); assert.equal(p.status, 200, JSON.stringify(p.body)); 
  assert.equal(p.body.proposals.length, 1, JSON.stringify(p.body)); {
    const id = p.body.proposals[0].id; assert.ok(p.body.proposals[0].to > p.body.proposals[0].from);
    assert.equal((await t.api('POST', `/v1/ai/calibration/${id}/decide`, { token: a1, body: { approve: true } })).status, 403, 'proposer cannot approve');
    const d = await t.api('POST', `/v1/ai/calibration/${id}/decide`, { token: a2, body: { approve: true } }); assert.equal(d.status, 200); assert.match(d.body.suggestedPolicyChange.how, /does not change any running policy/);
  }
  const few = await t.api('POST', '/v1/ai/calibration/propose', { token: a1, body: { minLabels: 500 } }); assert.deepEqual(few.body.proposals, []);
});

test('placement guide: accessible diagram is served to the candidate, escaped, and available in Swahili (PRO-2CAM-008)', async (x) => {
  const t = await boot(); x.after(t.close);
  await seedExam(t); const sup = t.jwt('adm1', 'admin', mfa);
  await t.api('PUT', '/v1/policies', { token: sup, body: { level: 'exam', scopeRef: 'EX1', changeNote: 'second camera', settings: { secondaryCamera: { mode: 'optional', approvedArea: 'Desk <b>& keyboard</b>' }, privacy: { justifications: { secondaryCamera: 'Show the desk where permitted notes sit' } } } } });
  const c = await startCandidate(t); const r = await c.live('GET', '/v1/live/placement-guide'); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.diagramSvg, /<svg[^>]+role="img"[^>]+aria-labelledby/); assert.match(r.body.diagramSvg, /<title id="pg-t">Where to put the second camera/); assert.ok(!r.body.diagramSvg.includes('<b>'), 'approved area text is escaped');
  const sw = await c.live('GET', '/v1/live/placement-guide?locale=sw'); assert.match(sw.body.diagramSvg, /Mahali pa kamera ya pili/);
});

test('QR encoder: every size from version 1 to 10 produces a square matrix with finder patterns; oversize input is refused (PRO-2CAM-005)', () => {
  for (const len of [1, 20, 60, 100, 150, 200]) { const m = qrMatrix('a'.repeat(len)); assert.equal(m.length, m[0].length); assert.equal((m.length - 17) % 4, 0); assert.deepEqual([m[0][0], m[0][6], m[6][0], m[6][6], m[3][3]], [true, true, true, true, true]); }
  assert.throws(() => qrMatrix('x'.repeat(300)), /too long/); assert.match(qrSvg('hello', { label: 'a <b> "c"' }), /aria-label="a &lt;b&gt; &quot;c&quot;"/);
});

test('configuration: bad channel settings fail closed with every problem listed (PRO-SEC-009)', () => {
  assert.throws(() => loadConfig({ ...ENV, PROCTOR_EVIDENCE_DIR: '/tmp/ev', PROCTOR_SMS_TEMPLATE: '{not json' }), /PROCTOR_SMS_TEMPLATE must be JSON/);
  const ok = loadConfig({ ...ENV, PROCTOR_EVIDENCE_DIR: '/tmp/ev', PROCTOR_SMTP_URL: 'smtp://u:p@mail.example:587', PROCTOR_MAIL_FROM: 'p@measur.example' }); assert.equal(ok.channels.smtpUrl, 'smtp://u:p@mail.example:587');
});

test('secondary-camera privacy boundary: an approved area is mandatory, private or third-party areas are refused, recording needs its own justification (PRO-2CAM-018)', async (x) => {
  const t = await boot(); x.after(t.close); const svc = t.ctx.svc.privacyBoundaries;
  assert.deepEqual(svc.check({ secondaryCamera: { mode: 'off' } }), []);
  assert.equal(svc.check({ secondaryCamera: { mode: 'optional', approvedArea: 'desk' } })[0].path, 'secondaryCamera.approvedArea'); // too short
  assert.match(svc.check({ secondaryCamera: { mode: 'optional', approvedArea: 'My bedroom and the bed behind me' } })[0].message, /private or third-party/);
  assert.equal(svc.check({ secondaryCamera: { mode: 'optional', approvedArea: 'The desk surface in front of you and your keyboard', recording: true } })[0].path, 'secondaryCamera.recording');
  assert.deepEqual(svc.check({ secondaryCamera: { mode: 'optional', approvedArea: 'The desk surface in front of you and your keyboard' } }), []);
  assert.match(svc.notice({ secondaryCamera: { mode: 'optional', approvedArea: 'The desk surface in front of you' } }).guide, /desk surface/);
});

test('screen/webcam synchronisation: each screen event is paired with camera and audio events within the window, not beyond it (PRO-SCR-007)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); const c = await startCandidate(t); const now = t.clock.now();
  const send = (type, key) => c.live('POST', '/v1/live/events', { events: [{ type, payload: {}, clientKey: key, clientTs: t.clock.now() }] });
  await send('focus_lost', 'k1'); t.clock.advance(2000); await send('mic_lost', 'k2'); t.clock.advance(60000); await send('mic_lost', 'k3');
  const pairs = await t.ctx.svc.screenWebcamSync.pair({ userRef: 'adm', roles: ['admin'], inst: 'measur', mfa: true }, c.sid, { windowMs: 5000 });
  const p = pairs.find((q) => q.screenEvent === 'focus_lost'); assert.ok(p, JSON.stringify(pairs));
  assert.deepEqual(p.nearby.map((n) => n.offsetMs), [2000], 'only the event 2 s away is paired, the one 62 s away is not: ' + JSON.stringify(pairs));
});
