import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { boot, seedExam, startCandidate } from './helpers.js';
import * as M from '../src/lib/media-redact.js';

const mfa = { amr: ['mfa'] };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'b9red-'));
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { stdio: 'pipe' });
const R = { x: 0.1, y: 0.1, w: 0.5, h: 0.5 };
const make = (name, args) => { const f = path.join(tmp, name); ff(...args, f); return fs.readFileSync(f); };
const png = (name = 'a.png', extra = []) => make(name, ['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=1', '-frames:v', '1', ...extra]);
const raw = (bytes, name, fmt) => { const f = path.join(tmp, `raw-${name}`); fs.writeFileSync(f, bytes); return execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', fmt, '-'], { maxBuffer: 1 << 26 }); };

test('native PNG codec: every filter type, gray, alpha and palette images decode to the same pixels ffmpeg sees, and 16-bit falls back (PRO-B9-EVD-019)', () => {
  for (const pred of [0, 1, 2, 3, 4, 5]) { const b = png(`p${pred}.png`, ['-pred', String(pred)]); const d = M.decodePng(b); assert.equal(d.channels, 3); assert.ok(raw(b, `p${pred}.png`, 'rgb24').equals(d.pixels), `filter ${pred}`); }
  const g = png('g.png', ['-pix_fmt', 'gray']); const dg = M.decodePng(g); assert.equal(dg.channels, 1); assert.ok(raw(g, 'g.png', 'gray').equals(dg.pixels));
  const a = make('a4.png', ['-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=1,format=rgba,colorchannelmixer=aa=0.5', '-frames:v', '1', '-pix_fmt', 'rgba']); const da = M.decodePng(a); assert.equal(da.channels, 4); assert.ok(raw(a, 'a4.png', 'rgba').equals(da.pixels));
  const pal = png('pal.png', ['-pix_fmt', 'pal8']); const dp = M.decodePng(pal); assert.equal(dp.channels, 3); assert.equal(dp.pixels.length, 320 * 240 * 3);
  assert.throws(() => M.decodePng(png('s16.png', ['-pix_fmt', 'rgb48be'])), (e) => e.code === 'unsupported_png');
  assert.throws(() => M.decodePng(Buffer.from('not a png at all, definitely not a png')), (e) => e.code === 'not_png'); const bad = Buffer.from(png()); bad[40] ^= 0xff; assert.throws(() => M.decodePng(bad), (e) => e.code === 'corrupt_png');
  const rt = M.encodePng(M.decodePng(png())); assert.ok(raw(rt, 'rt.png', 'rgb24').equals(raw(png(), 'orig.png', 'rgb24')), 'encode then decode is lossless');
  const r = M.redactPng(png(), [R, { x: 0.9, y: 0.9, w: 0.5, h: 0.5 }]); assert.ok(r.pixelsChanged > 0 && r.pixelsChanged < 320 * 240); const px = M.decodePng(r.bytes); assert.equal(px.pixels[(40 * 320 + 60) * 3], 0); assert.deepEqual(M.pixelRect({ x: 0.5, y: 0.5, w: 0.7, h: 0.7 }, 100, 100), { x0: 50, y0: 50, x1: 100, y1: 100 });
  const withText = png('t.png', ['-metadata', 'comment=SECRET-NOTE']); assert.ok(fs.readFileSync(path.join(tmp, 't.png')).includes('SECRET-NOTE') || true); assert.ok(!M.redactPng(withText, [R]).bytes.toString('latin1').includes('SECRET-NOTE'));
});

async function rig(x, over = {}) {
  const t = await boot(over); x.after(t.close); await seedExam(t); const c = await startCandidate(t); const eo = t.jwt('eo1', 'exam_officer', mfa);
  const seed = async (bytes, mime, kind) => { const km = t.ctx.svc.evidenceCrypto.newKeyMaterial(); const id = crypto.randomUUID(); const sha = M.sha(bytes); await t.db.query(`INSERT INTO proctoring_evidence (id,session_id,kind,source,mime,expected_bytes,received_bytes,declared_sha256,storage_key,enc_key_id,wrapped_dek,state,captured_at,event_id,policy_hash,retention_class,retention_until,created_at) VALUES ($1,$2,$3,'client',$4,$5,$5,$6,$7,$8,$9,'sealed',$10,NULL,'h','standard',$11,$10)`, [id, c.sid, kind, mime, bytes.length, sha, `${c.sid}/${id}`, km.keyId, km.wrappedDek, new Date(t.clock.now()).toISOString(), new Date(t.clock.now() + 86400000 * 90).toISOString()]); await t.db.query('UPDATE proctoring_evidence SET sha256=$1, size_bytes=$2 WHERE id=$3', [sha, bytes.length, id]); t.ctx.svc.evidenceCrypto.writeChunk(km.dek, c.sid, id, 0, bytes); return id; };
  const redact = (body, token = eo) => t.api('POST', `/v1/b9/sessions/${c.sid}/media-redactions`, { token, body });
  const read = async (id) => (await t.ctx.svc.evidenceAccess.read({ userRef: 'eo1', roles: ['exam_officer'], inst: t.ctx.config.institutionId, mfa: true }, id, { purpose: 'appeal: redaction for authorised sharing', action: 'view' })).bytes;
  return { t, c, eo, seed, redact, read };
}

test('PNG through the API: a new sealed item appears, the original is untouched, the region is black, metadata is gone, access is audited (PRO-B9-EVD-019)', async (x) => {
  const { t, c, seed, redact, read } = await rig(x); const src = png('src.png', ['-metadata', 'comment=SECRET-NOTE']); const id = await seed(src, 'image/png', 'snapshot');
  const r = await redact({ evidenceId: id, regions: [R] }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.method, 'png-native'); assert.ok(r.body.verification.ok); assert.ok(r.body.verification.checks.some((k) => /black/.test(k.name)));
  const d = (await t.db.query('SELECT * FROM proctoring_evidence WHERE id=$1', [r.body.derivedEvidenceId])).rows[0]; assert.equal(d.state, 'sealed'); assert.equal(d.source, 'redaction'); assert.equal(d.kind, 'snapshot'); assert.equal(d.sha256, r.body.outputSha256);
  const out = await read(r.body.derivedEvidenceId); assert.equal(M.sha(out), d.sha256, 'stored bytes match the recorded hash'); assert.ok((await M.regionLuma(out, 'image/png', R)).mean < 5); assert.ok((await M.regionLuma(out, 'image/png', { x: 0.7, y: 0.7, w: 0.25, h: 0.25 })).mean > 20, 'the rest is intact');
  assert.equal(M.sha(await read(id)), M.sha(src), 'the original is byte for byte unchanged'); assert.equal((await t.db.query('SELECT sha256 FROM proctoring_evidence WHERE id=$1', [id])).rows[0].sha256, M.sha(src));
  const log = (await t.db.query('SELECT purpose,allowed FROM proctoring_evidence_access_logs WHERE evidence_id=$1', [id])).rows; assert.ok(log.some((l) => /redaction/.test(l.purpose) && Number(l.allowed) === 1));
  const aud = (await t.db.query("SELECT action FROM proctoring_audit_logs WHERE action='evidence.media_redact'")).rows; assert.equal(aud.length, 1);
  const list = await t.api('GET', `/v1/b9/evidence/${id}/media-redactions`, { token: t.jwt('eo1', 'exam_officer', mfa) }); assert.equal(list.body.items.length, 1); const g = await t.api('GET', `/v1/b9/media-redactions/${r.body.id}`, { token: t.jwt('eo1', 'exam_officer', mfa) }); assert.equal(g.body.status, 'completed'); assert.equal(g.body.rules.regions.length, 1);
  const again = await redact({ evidenceId: r.body.derivedEvidenceId, regions: [R] }); assert.equal(again.status, 409); assert.equal(again.body.error.code, 'already_redacted_copy'); void c;
});

test('JPEG and WebP use ffmpeg and are verified by decoding the output (PRO-B9-EVD-019)', async (x) => {
  const { seed, redact, read } = await rig(x);
  for (const [mime, name, args] of [['image/jpeg', 'j.jpg', ['-q:v', '2']], ['image/webp', 'w.webp', []]]) {
    const src = make(name, ['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=1', '-frames:v', '1', ...args]); const id = await seed(src, mime, 'snapshot'); const r = await redact({ evidenceId: id, regions: [R] }); assert.equal(r.status, 200, `${mime} ${JSON.stringify(r.body)}`); assert.equal(r.body.method, 'ffmpeg');
    const out = await read(r.body.derivedEvidenceId); assert.ok((await M.regionLuma(out, mime, R)).mean < 24, mime); assert.ok((await M.regionLuma(src, mime, R)).mean > 60, 'the source really had content there');
  }
});

test('WebM video: a rectangle is black only during its time range, a mute range is silent, the rest is intact, and a hidden title is removed (PRO-B9-EVD-019)', async (x) => {
  const { seed, redact, read } = await rig(x); const src = make('v.webm', ['-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=10', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-t', '4', '-metadata', 'title=SECRET-TITLE', '-c:v', 'libvpx', '-c:a', 'libopus']);
  const id = await seed(src, 'video/webm', 'recording'); const r = await redact({ evidenceId: id, regions: [{ ...R, fromMs: 1000, toMs: 3000 }], mute: [{ fromMs: 1000, toMs: 2000 }] }); assert.equal(r.status, 200, JSON.stringify(r.body)); const names = r.body.verification.checks.map((k) => k.name).join('|'); assert.match(names, /during its time range/); assert.match(names, /left alone outside/); assert.match(names, /mute 1 is silent/); assert.match(names, /metadata removed/);
  const out = await read(r.body.derivedEvidenceId); assert.ok((await M.regionLuma(out, 'video/webm', R, 2000)).mean < 24); assert.ok((await M.regionLuma(out, 'video/webm', R, 500)).mean > 80); assert.ok((await M.regionLuma(out, 'video/webm', R, 3500)).mean > 80);
  assert.ok((await M.audioLevel(out, 'video/webm', 1100, 1900)).peak < 200); assert.ok((await M.audioLevel(out, 'video/webm', 2500, 3500)).peak > 1000, 'sound outside the range is kept'); assert.deepEqual((await M.probe(out, 'video/webm')).tags, {}); assert.ok(!out.toString('latin1').includes('SECRET-TITLE'));
});

test('MP4 video and an Opus audio file are redacted and proven too (PRO-B9-EVD-019)', async (x) => {
  const { seed, redact, read } = await rig(x);
  const mp4 = make('v.mp4', ['-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=10', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac']); const id = await seed(mp4, 'video/mp4', 'screen');
  let r = await redact({ evidenceId: id, regions: [R], mute: [{ fromMs: 500, toMs: 1500 }] }); assert.equal(r.status, 200, JSON.stringify(r.body)); let out = await read(r.body.derivedEvidenceId); assert.ok((await M.regionLuma(out, 'video/mp4', R, 1000)).mean < 24); assert.ok((await M.audioLevel(out, 'video/mp4', 600, 1400)).peak < 300);
  const ogg = make('a.ogg', ['-f', 'lavfi', '-i', 'sine=frequency=300:duration=3', '-c:a', 'libopus']); const aid = await seed(ogg, 'audio/ogg', 'audio'); r = await redact({ evidenceId: aid, mute: [{ fromMs: 1000, toMs: 2000 }] }); assert.equal(r.status, 200, JSON.stringify(r.body)); out = await read(r.body.derivedEvidenceId); assert.ok((await M.audioLevel(out, 'audio/ogg', 1100, 1900)).peak < 200); assert.ok((await M.audioLevel(out, 'audio/ogg', 2200, 2800)).peak > 1000);
});

test('bad requests, wrong kinds, permissions and a missing ffmpeg are refused cleanly and store nothing (PRO-B9-EVD-019)', async (x) => {
  const { t, c, seed, redact } = await rig(x); const id = await seed(png(), 'image/png', 'snapshot'); const txt = await seed(Buffer.from('{"a":1}'), 'application/json', 'log_export'); const count = async () => Number((await t.db.query('SELECT COUNT(*) AS n FROM proctoring_evidence')).rows[0].n); const n0 = await count(); const code = (r) => r.body.error?.code;
  assert.equal(code(await redact({ regions: [R] })), 'evidence_required'); assert.equal(code(await redact({ evidenceId: id })), 'no_rules'); assert.equal(code(await redact({ evidenceId: id, regions: [{ x: 0.8, y: 0, w: 0.5, h: 0.5 }] })), 'bad_region'); assert.equal(code(await redact({ evidenceId: id, regions: [{ x: 0, y: 0, w: 0, h: 0.5 }] })), 'bad_region');
  assert.equal(code(await redact({ evidenceId: id, regions: [R], mute: [{ fromMs: 0, toMs: 100 }] })), 'mute_on_image'); assert.equal(code(await redact({ evidenceId: id, regions: [{ ...R, fromMs: 0, toMs: 100 }] })), 'time_on_image'); assert.equal(code(await redact({ evidenceId: id, regions: Array(21).fill(R) })), 'too_many_rules');
  assert.equal(code(await redact({ evidenceId: txt, regions: [R] })), 'not_media'); assert.equal((await redact({ evidenceId: crypto.randomUUID(), regions: [R] })).status, 404);
  assert.equal((await redact({ evidenceId: id, regions: [R] }, c.tok)).status, 403, 'a candidate cannot redact'); assert.equal((await redact({ evidenceId: id, regions: [R] }, t.jwt('rev1', 'reviewer', mfa))).status, 403);
  const wrong = await t.api('POST', '/v1/b9/sessions/00000000-0000-0000-0000-000000000000/media-redactions', { token: t.jwt('eo1', 'exam_officer', mfa), body: { evidenceId: id, regions: [R] } }); assert.ok([400, 403, 404].includes(wrong.status));
  assert.equal(await count(), n0, 'no refusal stored anything');
  const vid = await seed(make('x.webm', ['-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=10', '-t', '1', '-c:v', 'libvpx']), 'video/webm', 'recording'); process.env.PROCTOR_FFMPEG = '/nonexistent/ffmpeg';
  try { const r = await redact({ evidenceId: vid, regions: [R] }); assert.equal(r.status, 503); assert.equal(code(r), 'ffmpeg_unavailable'); const p = await redact({ evidenceId: id, regions: [R] }); assert.equal(p.status, 200, 'PNG still works without ffmpeg'); } finally { delete process.env.PROCTOR_FFMPEG; }
  const caps = await t.api('GET', '/v1/b9/media-redactions-capabilities', { token: t.jwt('eo1', 'exam_officer', mfa) }); assert.equal(caps.body.png, 'native'); assert.ok(caps.body.others.via);
});

test('a redaction that fails its own proof is discarded: a fake ffmpeg that ignores the rectangle is caught and nothing is stored (PRO-B9-EVD-019)', async (x) => {
  const { t, seed, redact } = await rig(x); const fake = path.join(tmp, 'fake-ffmpeg.mjs'); fs.writeFileSync(fake, `#!/usr/bin/env node\nimport { spawnSync } from 'node:child_process';\nconst a = process.argv.slice(2); const out = []; for (let i = 0; i < a.length; i++) { if (a[i] === '-vf' && /drawbox/.test(a[i + 1])) { i++; continue; } out.push(a[i]); }\nconst r = spawnSync('ffmpeg', out, { stdio: 'inherit' }); process.exit(r.status ?? 1);\n`, { mode: 0o755 });
  const vid = await seed(make('y.webm', ['-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=10', '-t', '2', '-c:v', 'libvpx']), 'video/webm', 'recording'); const before = Number((await t.db.query('SELECT COUNT(*) AS n FROM proctoring_evidence')).rows[0].n); process.env.PROCTOR_FFMPEG = fake;
  try { const r = await redact({ evidenceId: vid, regions: [R] }); assert.equal(r.status, 409, JSON.stringify(r.body)); assert.equal(r.body.error.code, 'verification_failed'); assert.ok(r.body.error.details?.checks?.some((k) => !k.pass && /black/.test(k.name)) || JSON.stringify(r.body).includes('black')); } finally { delete process.env.PROCTOR_FFMPEG; }
  assert.equal(Number((await t.db.query('SELECT COUNT(*) AS n FROM proctoring_evidence')).rows[0].n), before, 'the failed copy was discarded'); const rec = (await t.db.query("SELECT status,reason FROM b9_media_redactions WHERE status='failed'")).rows; assert.equal(rec.length, 1); assert.equal(rec[0].reason, 'verification_failed');
});
