import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam } from './helpers.js';

const mfa = { amr: ['mfa'] };
test('every state-changing request goes through the CSRF decision: cross-site origins, cookie-only calls, form-style bodies and text/plain JSON are refused, normal calls pass (PRO-B9-SEC-004)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); const a = t.jwt('adm1', 'admin', mfa); const url = t.base ?? '';
  const body = { level: 'exam', scopeRef: 'EX1', changeNote: 'csrf test', settings: {} };
  let r = await t.api('PUT', '/v1/policies', { token: a, body, headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' } }); assert.equal(r.status, 403, JSON.stringify(r.body)); assert.equal(r.body.error.code, 'csrf_origin');
  r = await t.api('PUT', '/v1/policies', { token: a, body, headers: { 'content-type': 'text/plain' } }); assert.equal(r.status, 415, JSON.stringify(r.body)); assert.equal(r.body.error.code, 'unsupported_media_type');
  r = await t.api('PUT', '/v1/policies', { token: a, body, headers: { 'content-type': 'application/x-www-form-urlencoded' } }); assert.equal(r.status, 415);
  r = await t.api('PUT', '/v1/policies', { body, headers: { cookie: 'session=abc' } }); assert.equal(r.status, 403); assert.equal(r.body.error.code, 'csrf_cookie_only');
  r = await t.api('PUT', '/v1/policies', { token: a, body, headers: { 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' } }); assert.equal(r.status, 403);
  r = await t.api('PUT', '/v1/policies', { token: a, body }); assert.notEqual(r.status, 403, 'a normal call is not refused'); assert.notEqual(r.status, 415);
  r = await t.api('GET', '/v1/policies/effective?exam=EX1', { token: a, headers: { origin: 'https://evil.example' } }); assert.notEqual(r.body?.error?.code, 'csrf_origin', 'reads are never blocked by the CSRF rule');
  const same = new URL(t.ctx.config.publicBaseUrl).origin; r = await t.api('PUT', '/v1/policies', { token: a, body, headers: { origin: same, 'sec-fetch-site': 'same-origin' } }); assert.notEqual(r.status, 403, 'this site may call itself');
  r = await t.api('GET', '/v1/b9/security/csrf/refusals', { token: a }); assert.equal(r.status, 200); for (const k of ['csrf_origin', 'csrf_content_type', 'csrf_cookie_only']) assert.ok(r.body.byReason[k] >= 1, k);
  assert.equal((await t.api('GET', '/v1/b9/security/csrf', { token: t.jwt('inv1', 'invigilator', mfa) })).status, 403); void url;
});

test('the assessment runs the live decision function and passes; a cookie anywhere in src would fail it; the token functions bind to user, session and time (PRO-B9-SEC-004)', async (x) => {
  const t = await boot(); x.after(t.close); const a = t.jwt('adm1', 'admin', mfa);
  const r = await t.api('GET', '/v1/b9/security/csrf', { token: a }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.ok, true, JSON.stringify(r.body.cases.filter((c) => !c.pass))); assert.ok(r.body.cases.length >= 9); assert.equal(r.body.cookies.setsCookies, false);
  const S = t.ctx.svc.b9Csrf; const tok = S.issueToken('u1', 's1'); assert.equal(S.verifyToken(tok, 'u1', 's1'), true); assert.equal(S.verifyToken(tok, 'u2', 's1'), false); assert.equal(S.verifyToken(tok, 'u1', 's2'), false); assert.equal(S.verifyToken(tok + 'x', 'u1', 's1'), false); assert.equal(S.verifyToken('', 'u1'), false); assert.equal(S.verifyToken('a.b', 'u1'), false);
  t.clock.advance(7300 * 1000); assert.equal(S.verifyToken(tok, 'u1', 's1'), false, 'expired');
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-')); fs.writeFileSync(path.join(dir, 'x.js'), "res.setHeader('Set-Cookie', 'a=b')"); assert.equal(t.ctx.svc.b7Csrf.scanSource(dir).setsCookies, true);
});
