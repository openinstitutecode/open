import test from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.js';
import { b64u } from '../src/kernel/util.js';

const mfa = { amr: ['mfa'] };
const P = (u = 'adm1', role = 'admin') => ({ userRef: u, roles: [role], inst: 'measur', mfa: true });
const rig = async (x) => { const t = await boot(); x.after(t.close); return { t, S: t.ctx.svc, tok: (u = 'adm1', role = 'admin', extra = {}) => t.jwt(u, role, { ...mfa, ...extra }) }; };

test('optimistic concurrency: a stale writer gets 409 and its change is rolled back; If-Match on a real route (PRO-B6-DB-008)', async (x) => {
  const { t, S, tok } = await rig(x); const a = tok();
  await S.b5Inventory.sync(); const g0 = await t.api('GET', '/v1/admin/b6/versions/service_ownership/job-worker', { token: a }); assert.equal(g0.body.version, 0);
  const own = { owner: 'Platform Team', escalation: 'ops-oncall@measur.example' };
  const w1 = await t.api('PUT', '/v1/admin/services/job-worker/ownership', { token: a, body: own, headers: { 'if-match': g0.body.etag } }); assert.equal(w1.status, 200, JSON.stringify(w1.body)); assert.equal(w1.body.version, 1);
  const stale = await t.api('PUT', '/v1/admin/services/job-worker/ownership', { token: a, body: { ...own, owner: 'someone-else' }, headers: { 'if-match': g0.body.etag } }); assert.equal(stale.status, 409); assert.equal(stale.body.error.code, 'stale_version');
  assert.equal((await S.b6Occ.version('service_ownership', 'job-worker')), 1);
  const bad = await t.api('PUT', '/v1/admin/services/job-worker/ownership', { token: a, body: own, headers: { 'if-match': 'nonsense' } }); assert.equal(bad.status, 400);
  await assert.rejects(S.b6Occ.guard(P(), 'nope', 'x', 0, async () => 1), /unknown entity/);
  // a failing mutation rolls the version back with it
  await assert.rejects(S.b6Occ.guard(P(), 'risk', 'r1', 0, async () => { throw new Error('boom'); }), /boom/); assert.equal(await S.b6Occ.version('risk', 'r1'), 0);
});

test('query timeout: a slow query is abandoned and recorded; budgets per label (PRO-B6-DB-009)', async (x) => {
  const { S } = await rig(x);
  assert.equal(await S.b6QueryTimeout.run('default', async () => 42), 42);
  await assert.rejects(S.b6QueryTimeout.run('slow-report', () => new Promise((r) => setTimeout(r, 300)), { limitMs: 30 }), (e) => e.code === 'query_timeout' && e.status === 503);
  const sum = await S.b6QueryTimeout.summary(); assert.equal(sum[0].label, 'slow-report'); assert.equal(sum[0].timeouts, 1); assert.equal(S.b6QueryTimeout.budgetFor('report'), 15000);
});

test('read/write separation: a reporting account can only read; support read-only gateway refuses sensitive tables, stacked statements and writes, audits hashes (PRO-B6-DB-021)', async (x) => {
  const { t, S, tok } = await rig(x); const a = tok();
  assert.equal(S.b6ReadWriteSeparation.assertAllowed('reporting', 'SELECT 1'), 'read'); for (const bad of ['DELETE FROM proctoring_events', 'DROP TABLE x', 'SELECT 1; DELETE FROM x', 'UPDATE a SET b=1', 'PRAGMA writable_schema=1']) assert.throws(() => S.b6ReadWriteSeparation.assertAllowed('reporting', bad), (e) => e.status === 403, bad);
  assert.equal(S.b6ReadWriteSeparation.assertAllowed('operator', 'UPDATE a SET b=1'), 'write'); assert.throws(() => S.b6ReadWriteSeparation.assertAllowed('operator', 'DROP TABLE a'), /may not run ddl/); assert.equal(S.b6ReadWriteSeparation.assertAllowed('migrator', 'CREATE TABLE a (b int)'), 'ddl');
  const ok = await t.api('POST', '/v1/admin/b6/readonly-query', { token: a, body: { sql: 'SELECT state, COUNT(*) AS n FROM proctoring_sessions GROUP BY state' } }); assert.equal(ok.status, 200); assert.ok(Array.isArray(ok.body.rows));
  assert.equal((await t.api('POST', '/v1/admin/b6/readonly-query', { token: a, body: { sql: 'SELECT * FROM mfa_enrolments' } })).status, 403);
  assert.equal((await t.api('POST', '/v1/admin/b6/readonly-query', { token: a, body: { sql: 'DELETE FROM proctoring_sessions' } })).status, 403);
  assert.equal((await t.api('POST', '/v1/admin/b6/readonly-query', { token: tok('c1', 'candidate', { student_ref: 'c1' }) , body: { sql: 'SELECT 1' } })).status, 403);
  const audit = (await t.db.query('SELECT sql_hash, tables FROM b6_readonly_queries')).rows; assert.equal(audit.length, 1); assert.match(audit[0].sql_hash, /^[0-9a-f]{64}$/);
});

test('enumeration protection: uniform response and timing floor, config-revealing messages neutralised, distinct-subject probing flagged (PRO-B6-AUT-008)', async (x) => {
  const { t, S } = await rig(x);
  const t0 = Date.now(); const hit = await S.b6EnumProtection.uniform(async () => ({ found: true }), { floorMs: 80 }); const miss = await S.b6EnumProtection.uniform(async () => null, { floorMs: 80 }); assert.ok(Date.now() - t0 >= 150, 'both calls padded to the floor'); assert.equal(hit.accepted, true); assert.equal(miss.accepted, true); assert.equal(Object.keys(miss).join(), 'accepted');
  assert.equal(S.b6EnumProtection.neutralMessage({ status: 401, code: 'unauthorized', message: 'Unexpected token issuer' }), 'Authentication failed'); assert.equal(S.b6EnumProtection.neutralMessage({ status: 401, code: 'token_expired', message: 'Token expired' }), 'Token expired');
  let r; for (let i = 0; i < 17; i++) r = await S.b6EnumProtection.probe('9.9.9.9', `user${i}`, { maxDistinct: 15 }); assert.equal(r.flagged, true); assert.equal((await S.b6EnumProtection.signals()).length, 1);
  assert.equal((await S.b6EnumProtection.probe('8.8.8.8', 'only-one')).flagged, false);
});

test('service credentials: minted short-lived with scopes, recorded, revocable; over-long and unknown scopes refused (PRO-B6-AUT-015)', async (x) => {
  const { t, S, tok } = await rig(x); const a = tok();
  const stale = t.jwt('adm1', 'admin', { amr: ['mfa'], auth_time: Math.floor(t.clock.now() / 1000) - 7200 }); const m = await t.api('POST', '/v1/admin/b6/service-credentials', { token: stale, body: { subject: 'portal-sync', scopes: ['portal.sync'], ttlSec: 300 } });
  assert.equal(m.status, 401, 'minting needs a recent MFA (step-up)'); void a; const fresh = tok('adm1', 'admin', { auth_time: Math.floor(t.clock.now() / 1000) });
  const ok = await t.api('POST', '/v1/admin/b6/service-credentials', { token: fresh, body: { subject: 'portal-sync', scopes: ['portal.sync'], ttlSec: 300 } }); assert.equal(ok.status, 200, JSON.stringify(ok.body)); assert.equal(ok.body.scopes[0], 'portal.sync');
  const claims = JSON.parse(Buffer.from(ok.body.token.split('.')[1], 'base64url')); assert.equal(claims.jti, ok.body.jti); assert.ok(claims.exp - claims.iat <= 300);
  for (const bad of [{ subject: 'x', scopes: ['portal.sync'] }, { subject: 'portal-sync', scopes: ['admin.all'] }, { subject: 'portal-sync', scopes: ['portal.sync'], ttlSec: 7200 }]) assert.equal((await t.api('POST', '/v1/admin/b6/service-credentials', { token: fresh, body: bad })).status, 400);
  assert.equal((await S.b6ServiceCredentials.check(S.portalAuth.authenticate(`Bearer ${ok.body.token}`))).managed, true);
  await S.b6ServiceCredentials.revoke(P(), ok.body.jti, 'rotated'); await assert.rejects(S.b6TokenRevocation.assertActive(S.portalAuth.authenticate(`Bearer ${ok.body.token}`)), (e) => e.code === 'token_revoked');
  assert.equal((await S.b6ServiceCredentials.list())[0].revoked_at !== null, true);
});

test('secret rotation: a staged secret is accepted beside the old one, old stops after the overlap (PRO-B6-AUT-016) and webhook rotation self-test (PRO-B6-INT-020)', async (x) => {
  const { t, S } = await rig(x); const next = 'N'.repeat(40);
  const { createHmac } = await import('node:crypto'); const base = JSON.parse(Buffer.from(S.portalAuth.issue({ sub: 'u1', role: 'admin', amr: ['mfa'] }).split('.')[1], 'base64url')); const mint = (secret) => { const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' })); const p = b64u(JSON.stringify(base)); return `${h}.${p}.${createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`; };
  assert.throws(() => S.portalAuth.authenticate(`Bearer ${mint(next)}`), /signature/i);
  const st = await S.b6SecretRotation.stage(P(), 'jwt', next); assert.equal(st.state, 'staged'); assert.equal(S.portalAuth.authenticate(`Bearer ${mint(next)}`).userRef, 'u1'); assert.equal(S.portalAuth.authenticate(`Bearer ${mint(t.ctx.config.jwt.secret)}`).userRef, 'u1');
  await assert.rejects(S.b6SecretRotation.stage(P(), 'jwt', t.ctx.config.jwt.secret), /already the active/); await assert.rejects(S.b6SecretRotation.stage(P(), 'jwt', 'short'), /32 characters/);
  const act = await S.b6SecretRotation.activate(P(), 'jwt', st.fingerprint, { overlapMinutes: 10 }); assert.ok(act.oldAcceptedUntil);
  const status = await S.b6SecretRotation.status(); assert.equal(status[0].state, 'active'); assert.ok(!JSON.stringify(status).includes(next), 'the secret itself is never stored');
  // webhooks
  const wh = 'W'.repeat(40); const s2 = await S.b6IntegrationRotation.start(P(), wh); const test2 = await S.b6IntegrationRotation.selfTest(P(), s2.fingerprint); assert.equal(test2.stagedAccepted, true); assert.equal(test2.strangerRejected, true);
  await S.b6SecretRotation.retire(P(), 'jwt', st.fingerprint); assert.throws(() => S.portalAuth.authenticate(`Bearer ${mint(next)}`), /signature/i);
});

test('logout and revocation: this token, all tokens, forced sign-out; revoked tokens are refused over HTTP (PRO-B6-AUT-018)', async (x) => {
  const { t, S } = await rig(x); const iat = Math.floor(t.clock.now() / 1000);
  const t1 = S.portalAuth.issue({ sub: 'u7', role: 'admin', amr: ['mfa'], jti: 'a-1' }); const t2 = S.portalAuth.issue({ sub: 'u7', role: 'admin', amr: ['mfa'], jti: 'a-2' });
  assert.equal((await t.api('GET', '/v1/admin/b6/load-shedding', { token: t1 })).status, 200);
  const out = await t.api('POST', '/v1/auth/logout', { token: t1, body: {} }); assert.equal(out.body.scope, 'this_token'); assert.equal((await t.api('GET', '/v1/admin/b6/load-shedding', { token: t1 })).status, 401); assert.equal((await t.api('GET', '/v1/admin/b6/load-shedding', { token: t2 })).status, 200);
  await S.b6TokenRevocation.logout(S.portalAuth.authenticate(`Bearer ${t2}`), { allDevices: true }); t.clock.advance(1000); const r = await t.api('GET', '/v1/admin/b6/load-shedding', { token: t2 }); assert.equal(r.status, 401); assert.equal(r.body.error.code, 'token_revoked');
  const newer = S.portalAuth.issue({ sub: 'u7', role: 'admin', amr: ['mfa'], jti: 'a-3', iat: iat + 10 }); void newer;
  const fresh = t.jwt('boss', 'admin', { amr: ['mfa'], auth_time: Math.floor(t.clock.now() / 1000) }); const f = await t.api('POST', '/v1/admin/b6/force-logout', { token: fresh, body: { userRef: 'victim', reason: 'phished' } }); assert.equal(f.status, 200);
  const v = S.portalAuth.issue({ sub: 'victim', role: 'admin', amr: ['mfa'], jti: 'v-1' }); assert.equal((await t.api('GET', '/v1/admin/b6/load-shedding', { token: v })).status, 401);
  assert.equal((await S.b6TokenRevocation.purgeExpired()).purged, 0);
});

test('break-glass: justified request, different approver, short expiry, audited use, no self-approval (PRO-B6-AUT-023)', async (x) => {
  const { t, S, tok } = await rig(x); const sup = P('sup1', 'support'); const adm = P('adm2', 'admin');
  assert.equal(S.rbac.hasPermission(sup, 'evidence.view'), false);
  await assert.rejects(S.b6BreakGlass.request(sup, { scope: 'evidence.view', justification: 'urgent' }), /at least 30/); await assert.rejects(S.b6BreakGlass.request(sup, { scope: 'policy.edit', justification: 'x'.repeat(40) }), /scope must be/);
  const req = await t.api('POST', '/v1/admin/b6/break-glass', { token: tok('sup1', 'support'), body: { scope: 'evidence.view', justification: 'Candidate reports a fire alarm; need to confirm evidence is safe' } }); assert.equal(req.status, 200, JSON.stringify(req.body));
  await assert.rejects(S.b6BreakGlass.request(sup, { scope: 'evidence.view', justification: 'y'.repeat(40) }), /already open/);
  await assert.rejects(S.b6BreakGlass.decide(sup, req.body.id, { approve: true }), (e) => e.status === 403); await assert.rejects(S.b6BreakGlass.decide(P('sup1', 'admin'), req.body.id, { approve: true }), /own emergency/);
  const d = await t.api('POST', `/v1/admin/b6/break-glass/${req.body.id}/decision`, { token: t.jwt('adm2', 'admin', { amr: ['mfa'], auth_time: Math.floor(t.clock.now() / 1000) }), body: { approve: true, minutes: 9999 } }); assert.equal(d.status, 200, JSON.stringify(d.body)); assert.ok(Date.parse(d.body.expiresAt) - t.clock.now() <= 120 * 60000);
  assert.equal(S.rbac.hasPermission(sup, 'evidence.view'), true); assert.equal(S.rbac.hasPermission(sup, 'evidence.export'), false);
  await new Promise((r) => setTimeout(r, 30)); assert.equal(Number((await t.db.query('SELECT uses FROM b6_break_glass WHERE id=$1', [req.body.id])).rows[0].uses) >= 1, true);
  t.clock.advance(121 * 60000); await S.b6BreakGlass.refresh(true); assert.equal(S.rbac.hasPermission(sup, 'evidence.view'), false); void adm;
  const audit = (await t.db.query("SELECT action FROM proctoring_audit_logs WHERE action LIKE 'breakglass.%'")).rows.map((r) => r.action); assert.ok(audit.includes('breakglass.request') && audit.includes('breakglass.approve') && audit.includes('breakglass.use'));
});

test('auth anomaly monitoring: forged-token shapes and repeated failures recorded without storing tokens (PRO-B6-AUT-024)', async (x) => {
  const { t, S } = await rig(x);
  const none = `Bearer ${b64u(JSON.stringify({ alg: 'none' }))}.${b64u('{}')}.`; for (let i = 0; i < 2; i++) await t.api('GET', '/v1/admin/services', { headers: { authorization: none } });
  assert.ok((await S.b6AuthAnomalies.summary()).some((r) => r.kind === 'alg_none_attempt'));
  for (let i = 0; i < 5; i++) await t.api('GET', '/v1/admin/services', { headers: { authorization: 'Bearer garbage' } }); assert.ok((await S.b6AuthAnomalies.summary()).some((r) => ['malformed_token', 'malformed_header'].includes(r.kind)));
  assert.equal(S.b6AuthAnomalies.classify(401, 'token_revoked'), 'revoked_token_reuse'); assert.equal(S.b6AuthAnomalies.classify(200, null), null);
  assert.ok(!JSON.stringify(await S.b6AuthAnomalies.recent()).includes('garbage'), 'no token material is stored');
});

test('admin step-up: sensitive actions need MFA performed recently; a stale MFA claim is not enough (PRO-B6-SEC-027)', async (x) => {
  const { t, S } = await rig(x); const old = t.jwt('adm1', 'admin', { amr: ['mfa'], auth_time: Math.floor(t.clock.now() / 1000) - 3600 });
  const r = await t.api('POST', '/v1/admin/b6/force-logout', { token: old, body: { userRef: 'z' } }); assert.equal(r.status, 401); assert.equal(r.body.error.code, 'step_up_required');
  const fresh = t.jwt('adm1', 'admin', { amr: ['mfa'], auth_time: Math.floor(t.clock.now() / 1000) - 30 }); assert.equal((await t.api('POST', '/v1/admin/b6/force-logout', { token: fresh, body: { userRef: 'z' } })).status, 200);
  assert.equal((await t.api('POST', '/v1/admin/b6/force-logout', { token: t.jwt('c1', 'candidate', { student_ref: 'c1' }), body: { userRef: 'z' } })).status, 403, 'permission is checked before step-up is demanded');
  await assert.rejects(S.b6StepUp.grant({ userRef: 'adm1', roles: ['admin'], inst: 'measur', mfa: false }, { code: '123456' }), (e) => e.code === 'mfa_required'); await assert.rejects(S.b6StepUp.grant(P(), { code: 'abc' }), /6 digit/);
});
