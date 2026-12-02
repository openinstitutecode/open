import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';

const mfa = { amr: ['mfa'] };
async function routes(t) {
  const c = (await t.api('GET', '/v1/integration/contract', { token: t.jwt('portal', 'service') })).body;
  const out = [];
  for (const [p, ops] of Object.entries(c.paths)) for (const [m, op] of Object.entries(ops)) out.push({ method: m.toUpperCase(), path: p.replace(/\{[^}]+\}/g, 'x'), sec: op.security.map((s) => Object.keys(s)[0])[0] || 'public', perm: op['x-required-permission'], action: op['x-session-action'] });
  return out;
}

test('security: every protected route refuses a request with no credentials and none returns a server error (PRO-QA-009)', async (x) => {
  const t = await boot(); x.after(t.close);
  const rs = await routes(t);
  assert.ok(rs.length > 150);
  const bad = [];
  let k = 0;
  for (const r of rs) {
    if (!['portalJwt', 'sessionToken'].includes(r.sec)) continue;
    if (++k % 5 === 0) t.clock.advance(15 * 60000); // let the failed-authentication throttle (PRO-SEC-007) reset
    const res = await t.api(r.method, r.path, { body: r.method === 'GET' || r.method === 'DELETE' ? undefined : {} });
    if (res.status !== 401) bad.push(`${r.method} ${r.path} -> ${res.status}`);
  }
  assert.deepEqual(bad, []);
});

test('security: a candidate token cannot use any staff route, and forged or malformed tokens are refused (PRO-QA-009)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t);
  const rs = await routes(t);
  let cand = t.jwt('S1', 'candidate', { student_ref: 'S1' });
  const leaks = [];
  let k = 0;
  for (const r of rs) {
    if (r.sec !== 'portalJwt' || !r.perm) continue;
    if (++k % 20 === 0) { t.clock.advance(120000); cand = t.jwt('S1', 'candidate', { student_ref: 'S1' }); }
    const res = await t.api(r.method, r.path, { token: cand, body: r.method === 'GET' || r.method === 'DELETE' ? undefined : {} });
    if (res.status !== 403) leaks.push(`${r.method} ${r.path} -> ${res.status}`);
  }
  assert.deepEqual(leaks, []);
  const good = t.jwt('adm1', 'admin', mfa);
  const [h, p, s] = good.split('.');
  for (const tok of ['', 'abc', `${h}.${p}.`, `${h}.${p}.${s.slice(0, -2)}xx`, `${h}.${Buffer.from(JSON.stringify({ sub: 'adm1', role: 'admin', inst: 'measur', amr: ['mfa'], exp: 9999999999 })).toString('base64url')}.${s}`, `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${p}.`]) {
    assert.equal((await t.api('GET', '/v1/admin/architecture', { token: tok })).status, 401, tok.slice(0, 30));
  }
  assert.equal((await t.api('GET', '/v1/admin/architecture', { token: t.jwt('adm1', 'admin') })).status, 403, 'staff MFA is enforced');
});

test('security: one candidate cannot read or act on another candidate\'s session; hostile input never causes a 500 (PRO-QA-009)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t, { students: ['S1', 'S2'] });
  const a = await startCandidate(t, { student: 'S1' });
  const s2 = t.jwt('S2', 'candidate', { student_ref: 'S2' });
  for (const [m, p] of [['GET', `/v1/sessions/${a.sid}/notice`], ['POST', `/v1/sessions/${a.sid}/consent`], ['POST', `/v1/sessions/${a.sid}/preflight`], ['POST', `/v1/sessions/${a.sid}/pairing`]]) {
    const r = await t.api(m, p, { token: s2, body: m === 'GET' ? undefined : {} }); assert.equal(r.status, 403, `${m} ${p}`);
  }
  const admin = t.jwt('adm1', 'admin', mfa);
  const evil = ["' OR 1=1 --", '"; DROP TABLE proctoring_sessions; --', '../../etc/passwd', '%00', '<script>alert(1)</script>', 'A'.repeat(5000)];
  for (const e of evil) {
    for (const [m, p] of [['GET', `/v1/sessions/${encodeURIComponent(e)}/alert-timeline`], ['GET', `/v1/exams/${encodeURIComponent(e)}/live-health`], ['GET', `/v1/reports/sessions?examId=${encodeURIComponent(e)}`]]) {
      const r = await t.api(m, p, { token: admin }); assert.ok(r.status < 500, `${m} ${p.slice(0, 60)} -> ${r.status}`);
    }
  }
  assert.ok((await t.db.query('SELECT COUNT(*) AS n FROM proctoring_sessions')).rows[0].n >= 1, 'tables intact');
  const big = await t.api('POST', '/v1/live/events', { token: undefined, raw: Buffer.alloc(3 * 1024 * 1024, 1), headers: { 'content-type': 'application/json' } });
  assert.ok([401, 413].includes(big.status), 'oversized unauthenticated body -> ' + big.status);
});

test('security: session requests are signed and counters cannot be replayed or skipped backwards (PRO-QA-009)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t);
  const c = await startCandidate(t);
  const body = JSON.stringify({ events: [{ clientKey: 'q1', type: 'focus_lost' }] });
  const send = (counter, sigCounter = counter) => {
    const time = t.clock.now();
    const sig = t.ctx.svc.replayProtection.sign(c.start.signingKey, { method: 'POST', path: '/v1/live/events', counter: sigCounter, time, rawBody: body });
    return t.api('POST', '/v1/live/events', { raw: body, headers: { 'content-type': 'application/json', 'x-session-token': c.start.token, 'x-proctor-counter': String(counter), 'x-proctor-time': String(time), 'x-proctor-sig': sig } });
  };
  assert.equal((await send(1000)).status, 200);
  assert.notEqual((await send(1000)).status, 200, 'replay refused');
  assert.notEqual((await send(5)).status, 200, 'older counter refused');
  assert.notEqual((await send(1001, 1002)).status, 200, 'signature over a different counter refused');
  const tampered = await t.api('POST', '/v1/live/events', { raw: body, headers: { 'content-type': 'application/json', 'x-session-token': c.start.token.slice(0, -3) + 'abc', 'x-proctor-counter': '2000', 'x-proctor-time': String(t.clock.now()), 'x-proctor-sig': 'deadbeef' } });
  assert.equal(tampered.status, 401);
});
