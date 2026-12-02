import http from 'node:http';
import crypto from 'node:crypto';
import { createSqliteDb } from '../src/kernel/db.js';
import { createPgTestDb } from './pg-adapter.js';
import { createContext } from '../src/kernel/context.js';
import { loadConfig } from '../src/services/security/PRO-SEC-009.secrets.js';
import { createHandler } from '../src/api/server.js';

export const ENV = {
  PROCTOR_JWT_SECRET: 'j'.repeat(40), PROCTOR_TOKEN_SECRET: 't'.repeat(40), PROCTOR_WEBHOOK_SECRET: 'w'.repeat(40),
  PROCTOR_KEYS: JSON.stringify({ k1: Buffer.alloc(32, 7).toString('base64') }), PROCTOR_ACTIVE_KEY: 'k1',
  PROCTOR_EVIDENCE_DIR: '', PROCTOR_INSTITUTION_ID: 'measur', PROCTOR_PUBLIC_BASE_URL: 'http://localhost',
};

export async function boot(over = {}) {
  const { approvePia, realClock, dbWrap, ...envOver } = over; over = { ...envOver, approvePia };
  const dir = (await import('node:fs')).mkdtempSync('/tmp/ev-');
  const clock = realClock ? { now: () => Date.now(), advance() {} } : { t: Date.parse('2026-11-02T08:00:00Z'), now() { return this.t; }, advance(ms) { this.t += ms; } }; // realClock: browser tests, where the page signs with the real time
  const db0 = process.env.TEST_DB === 'pg' ? await createPgTestDb() : await createSqliteDb(); const db = dbWrap ? dbWrap(db0, clock) : db0;
  const ctx = await createContext({ db, config: loadConfig({ ...ENV, PROCTOR_EVIDENCE_DIR: dir, ...envOver }), clock, log: { error: (...a) => process.env.DEBUG_TESTS && console.error(...a), warn() {}, log() {} } });
  // approved institution-wide PIA so monitored exams can start (PRO-SEC-016 is tested separately with approvePia: false)
  if (over.approvePia !== false) await db.query("INSERT INTO privacy_impact_assessments (id, institution_id, scope, features, risks, summary, status, prepared_by, approved_by, approved_at, review_due_at, created_at) VALUES ('pia-test','measur','institution',$1,'[]','test assessment covering all features for the test-suite','approved','dpo1','dpo2',$2,$3,$2)", [JSON.stringify(['secondary_camera', 'audio', 'webcam_images', 'screen', 'ai']), new Date(clock.now()).toISOString(), new Date(clock.now() + 365 * 86400000).toISOString()]);
  const server = http.createServer(createHandler(ctx));
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const jwt = (sub, role, extra = {}) => ctx.svc.portalAuth.issue({ sub, role, ...extra });
  const api = async (method, path, { token, body, headers = {}, raw } = {}) => {
    const res = await fetch(base + path, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body && !raw ? { 'content-type': 'application/json' } : {}), ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
    const txt = await res.text(); let json; try { json = JSON.parse(txt); } catch { json = txt; }
    return { status: res.status, body: json, headers: res.headers };
  };
  // signed in-exam client
  const live = (tok) => {
    let counter = 0;
    return async (method, path, body, { rawBody } = {}) => {
      const payload = rawBody ?? (body ? JSON.stringify(body) : '');
      counter += 1; const time = clock.now();
      const sig = ctx.svc.replayProtection.sign(tok.signingKey, { method, path, counter, time, rawBody: payload });
      return api(method, path, { raw: payload || undefined, headers: { 'x-session-token': tok.token, 'x-proctor-counter': String(counter), 'x-proctor-time': String(time), 'x-proctor-sig': sig, ...(body ? { 'content-type': 'application/json' } : {}) } });
    };
  };
  return { ctx, db, clock, server, base, api, jwt, live, close: async () => { server.close(); await db.close(); } };
}

export const CAPS = { secureContext: true, getUserMedia: true, videoInputs: 1, audioInputs: 1, simultaneousCameras: 1, getDisplayMedia: true, fullscreen: true, webrtc: true, uplinkKbps: 2000, browser: { name: 'Chrome' } };
export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

/** portal service principal + exam + roster */
export async function seedExam(t, { examId = 'EX1', profile = 'continuous_assessment', students = ['S1'], duration = 60, questions = ['q1', 'q2'] } = {}) {
  const svc = t.jwt('portal', 'service');
  const now = t.clock.now();
  let r = await t.api('POST', '/v1/sync/exams', { token: svc, body: { examId, title: 'Test exam', opensAt: new Date(now - 60e3).toISOString(), closesAt: new Date(now + 7200e3).toISOString(), durationMinutes: duration, profile, questionRefs: questions } });
  if (r.status !== 200) throw new Error('sync exam: ' + JSON.stringify(r.body));
  r = await t.api('POST', `/v1/sync/exams/${examId}/roster`, { token: svc, body: { entries: students.map((s) => ({ studentRef: s })) } });
  if (r.status !== 200) throw new Error('roster: ' + JSON.stringify(r.body));
  return { svc };
}

/** drives a candidate to the active state; returns helper */
export async function startCandidate(t, { examId = 'EX1', student = 'S1' } = {}) {
  const tok = t.jwt(student, 'candidate', { student_ref: student });
  let r = await t.api('POST', `/v1/exams/${examId}/enter`, { token: tok, headers: { 'user-agent': UA } });
  if (r.status !== 200) throw new Error('enter: ' + JSON.stringify(r.body));
  const sid = r.body.sessionId || r.body.id;
  r = await t.api('GET', `/v1/sessions/${sid}/notice`, { token: tok });
  const notice = r.body;
  r = await t.api('POST', `/v1/sessions/${sid}/consent`, { token: tok, body: { noticeHash: notice.hash, acknowledgements: notice.requiredAcknowledgements } });
  if (r.status !== 200) throw new Error('consent: ' + JSON.stringify(r.body));
  r = await t.api('POST', `/v1/sessions/${sid}/preflight`, { token: tok, body: { capabilityReport: CAPS }, headers: { 'user-agent': UA } });
  if (r.status !== 200) throw new Error('preflight: ' + JSON.stringify(r.body));
  r = await t.api('POST', `/v1/sessions/${sid}/start`, { token: tok, body: { traits: { screen: '1920x1080' }, label: 'laptop' } });
  if (r.status !== 200) throw new Error('start: ' + JSON.stringify(r.body));
  return { sid, tok, start: r.body, live: t.live(r.body) };
}
