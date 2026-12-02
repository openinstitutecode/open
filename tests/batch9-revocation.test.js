import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { boot, seedExam, startCandidate } from './helpers.js';
import { b64u } from '../src/kernel/util.js';

const mfa = { amr: ['mfa'] };
const ISS = 'https://idp.test'; const AUD = 'proctor-client'; const EVENT = 'http://schemas.openid.net/event/backchannel-logout';
const idpKey = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }); const otherKey = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...idpKey.publicKey.export({ format: 'jwk' }), kid: 'idp-1', alg: 'RS256', use: 'sig' };
const rs256 = (claims, key = idpKey.privateKey, kid = 'idp-1') => { const h = b64u(JSON.stringify({ alg: 'RS256', typ: 'logout+jwt', kid })); const p = b64u(JSON.stringify(claims)); return `${h}.${p}.${b64u(crypto.sign('sha256', Buffer.from(`${h}.${p}`), key))}`; };

/** A stand-in identity provider: serves the JWKS and an introspection endpoint whose answers the test controls. */
async function rig(x, { oidc = {} } = {}) {
  const t = await boot(); x.after(t.close); await seedExam(t); const idp = { introspect: () => ({ active: true }), introspectCalls: 0, down: false };
  t.ctx.fetchImpl = async (url, opts) => { if (String(url).endsWith('/jwks')) return { ok: true, json: async () => ({ keys: [jwk] }) }; if (String(url).endsWith('/introspect')) { idp.introspectCalls++; if (idp.down) throw new Error('connect ECONNREFUSED'); return { ok: true, json: async () => idp.introspect(opts) }; } throw new Error(`unexpected fetch ${url}`); };
  t.ctx.config.oidc = { issuer: ISS, jwksUrl: `${ISS}/jwks`, backchannelLogout: true, logoutAffectsExamSessions: false, logoutAudience: AUD, introspectionUrl: `${ISS}/introspect`, introspectionClientId: 'proctor', introspectionClientSecret: 'secret', introspectionFailMode: 'closed', introspectionCacheSec: 30, ...oidc };
  await t.ctx.svc.portalAuth.refreshKeys();
  const logout = (claims, key) => ({ iss: ISS, aud: AUD, iat: Math.floor(t.clock.now() / 1000), jti: crypto.randomUUID(), events: { [EVENT]: {} }, ...claims, __key: key });
  const send = async (claims, { key, form = true } = {}) => { const { __key, ...c } = logout(claims, key); const tok = rs256(c, key || idpKey.privateKey); return t.api('POST', '/v1/auth/backchannel-logout', form ? { raw: `logout_token=${encodeURIComponent(tok)}`, headers: { 'content-type': 'application/x-www-form-urlencoded' } } : { body: { logout_token: tok } }); };
  return { t, idp, send, adm: () => t.jwt('adm1', 'admin', { ...mfa, sid: 'admin-sid' }) };
}

test('back-channel logout by session id: that sign-in session is ended at once, other sessions of the same user are not (PRO-B9-AUT-004)', async (x) => {
  const { t, send } = await rig(x); const a1 = t.jwt('adm1', 'admin', { ...mfa, sid: 'sid-1' }); const a2 = t.jwt('adm1', 'admin', { ...mfa, sid: 'sid-2' });
  assert.equal((await t.api('GET', '/v1/b9/auth/revocation-strategy', { token: a1 })).status, 200); assert.equal((await t.api('GET', '/v1/b9/auth/revocation-strategy', { token: a2 })).status, 200);
  let r = await send({ sid: 'sid-1' }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.sidRevoked, true);
  r = await t.api('GET', '/v1/b9/auth/revocation-strategy', { token: a1 }); assert.equal(r.status, 401); assert.equal(r.body.error.code, 'token_revoked');
  assert.equal((await t.api('GET', '/v1/b9/auth/revocation-strategy', { token: a2 })).status, 200, 'the other session is untouched');
  const list = await t.api('GET', '/v1/b9/auth/revocations', { token: a2 }); assert.equal(list.body.logouts.length, 1); assert.equal(list.body.revocations[0].kind, 'sid'); assert.ok(!JSON.stringify(list.body).includes('eyJ'), 'no raw token is kept');
});

test('back-channel logout by subject: every token issued before the logout is refused, later ones work; JSON bodies are accepted too (PRO-B9-AUT-004)', async (x) => {
  const { t, send } = await rig(x); const old = t.jwt('adm1', 'admin', mfa); assert.equal((await t.api('GET', '/v1/b9/auth/revocation-strategy', { token: old })).status, 200);
  t.clock.advance(1000); const r = await send({ sub: 'adm1' }, { form: false }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.subjectRevoked, true);
  assert.equal((await t.api('GET', '/v1/b9/auth/revocation-strategy', { token: old })).status, 401); t.clock.advance(2000); assert.equal((await t.api('GET', '/v1/b9/auth/revocation-strategy', { token: t.jwt('adm1', 'admin', mfa) })).status, 200);
});

test('every refusal reason of the logout endpoint is exercised: signature, issuer, audience, age, replay, event, nonce, subject, configuration (PRO-B9-AUT-004)', async (x) => {
  const { t, send } = await rig(x); const adm = t.jwt('adm1', 'admin', mfa); const code = (r) => r.body.error?.code;
  assert.equal(code(await send({ sid: 's' }, { key: otherKey.privateKey })), 'logout_signature');
  assert.equal(code(await send({ sid: 's', iss: 'https://evil.test' })), 'logout_issuer');
  assert.equal(code(await send({ sid: 's', aud: 'someone-else' })), 'logout_audience');
  assert.equal(code(await send({ sid: 's', iat: Math.floor(t.clock.now() / 1000) - 3600 })), 'logout_age');
  assert.equal(code(await send({ sid: 's', iat: Math.floor(t.clock.now() / 1000) + 3600 })), 'logout_age');
  assert.equal(code(await send({ sid: 's', jti: undefined })), 'logout_jti');
  assert.equal(code(await send({ sid: 's', events: {} })), 'logout_event');
  assert.equal(code(await send({ sid: 's', nonce: 'abc' })), 'logout_nonce');
  assert.equal(code(await send({ jti: crypto.randomUUID() })), 'logout_subject');
  const once = await send({ sid: 'sid-replay', jti: 'fixed-jti' }); assert.equal(once.status, 200); assert.equal(code(await send({ sid: 'sid-replay', jti: 'fixed-jti' })), 'logout_replay');
  assert.equal((await t.api('POST', '/v1/auth/backchannel-logout', { raw: 'nothing=1', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 400);
  assert.equal((await t.api('POST', '/v1/auth/backchannel-logout', { raw: 'logout_token=not.a.jwt', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 400);
  const plain = t.jwt('adm1', 'admin', mfa); assert.equal((await t.api('POST', '/v1/auth/backchannel-logout', { raw: `logout_token=${plain}`, headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 400, 'a bearer token is not a logout token');
  const rej = (await t.api('GET', '/v1/b9/auth/revocations', { token: adm })).body.rejected; assert.ok(rej.length >= 1);
  t.ctx.config.oidc.backchannelLogout = false; assert.equal((await send({ sid: 'x' })).status, 404, 'switched off, the endpoint does not exist'); t.ctx.config.oidc.backchannelLogout = true; t.ctx.config.oidc.issuer = null; t.ctx.config.jwt.issuer = null; assert.equal(code(await send({ sid: 'x' })), 'logout_not_configured');
});

test('a portal sign-out never interrupts a running exam by default, and ends the exam session tokens only when configured to (PRO-B9-AUT-004)', async (x) => {
  const a = await rig(x); const c = await startCandidate(a.t); let r = await a.send({ sub: 'S1' }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.sessionsNotified, 1); assert.equal(r.body.sessionsRevoked, 0);
  assert.equal((await a.t.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0].state, 'active'); const ev = (await a.t.db.query("SELECT payload FROM proctoring_events WHERE session_id=$1 AND type='portal_logout_notice'", [c.sid])).rows; assert.equal(ev.length, 1);
  assert.equal((await c.live('POST', '/v1/live/heartbeat', {})).status < 400, true, 'the exam session token still works');
  const b = await rig(x, { oidc: { logoutAffectsExamSessions: true } }); const c2 = await startCandidate(b.t); r = await b.send({ sub: 'S1' }); assert.equal(r.body.sessionsRevoked, 1);
  assert.equal((await c2.live('POST', '/v1/live/heartbeat', {})).status, 401, 'the old session token is dead; the candidate must sign in and resume');
});

test('introspection: active passes and is cached, inactive revokes the token, an outage fails closed with 503 or open when configured, and flagged routes call it (PRO-B9-AUT-004)', async (x) => {
  const { t, idp } = await rig(x); const adm = t.jwt('adm1', 'admin', mfa); const body = { sid: 'manual-sid', reason: 'testing manual session revocation' };
  let r = await t.api('POST', '/v1/b9/auth/revoke-idp-session', { token: adm, body }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(idp.introspectCalls, 1);
  r = await t.api('POST', '/v1/b9/auth/revoke-idp-session', { token: adm, body }); assert.equal(r.status, 200); assert.equal(idp.introspectCalls, 1, 'second call served from the cache');
  assert.equal((await t.api('GET', '/v1/b9/auth/revocations', { token: adm })).body.revocations.some((v) => v.kind === 'sid'), true); assert.equal(idp.introspectCalls, 1, 'unflagged routes do not call the identity provider');
  idp.introspect = () => ({ active: false }); t.clock.advance(1000); const adm2 = t.jwt('adm2', 'admin', mfa); r = await t.api('POST', '/v1/b9/auth/revoke-idp-session', { token: adm2, body }); assert.equal(r.status, 401); assert.equal(r.body.error.code, 'token_revoked'); assert.equal((await t.api('GET', '/v1/b9/auth/revocations', { token: adm2 })).status, 401, 'now revoked everywhere'); t.clock.advance(2000);
  idp.down = true; const adm3 = t.jwt('adm3', 'admin', mfa); r = await t.api('POST', '/v1/b9/auth/revoke-idp-session', { token: adm3, body }); assert.equal(r.status, 503); assert.equal(r.body.error.code, 'identity_provider_unavailable');
  t.ctx.config.oidc.introspectionFailMode = 'open'; r = await t.api('POST', '/v1/b9/auth/revoke-idp-session', { token: adm3, body }); assert.equal(r.status, 200, 'fail-open lets it through');
  t.ctx.config.oidc.introspectionUrl = null; assert.deepEqual(await t.ctx.svc.b9TokenRevocation.introspect({ jti: 'x' }, 'Bearer a.b.c'), { checked: false, reason: 'not_configured' });
  assert.equal((await t.api('POST', '/v1/b9/auth/revoke-idp-session', { token: adm, body: { sid: '', reason: 'a sufficiently long reason' } })).status, 400); assert.equal((await t.api('POST', '/v1/b9/auth/revoke-idp-session', { token: adm, body: { sid: 'x', reason: 'short' } })).status, 400);
});

test('the strategy report lists every token type with its mechanisms and states the gaps honestly (PRO-B9-AUT-004)', async (x) => {
  const { t } = await rig(x, { oidc: { logoutAudience: null, introspectionUrl: null, introspectionClientId: null } }); const adm = t.jwt('adm1', 'admin', mfa);
  let r = await t.api('GET', '/v1/b9/auth/revocation-strategy', { token: adm }); assert.equal(r.status, 200); assert.equal(r.body.tokenTypes.length, 4); assert.equal(r.body.identityProvider, true); assert.ok(r.body.gaps.some((g) => /audience/.test(g)) && r.body.gaps.some((g) => /introspection/.test(g)));
  assert.match(r.body.examPolicy, /never interrupts/); assert.equal(r.body.mechanisms.idpSessionRevocation.configured, true);
  t.ctx.config.oidc.issuer = null; t.ctx.config.oidc.jwksUrl = null; r = await t.api('GET', '/v1/b9/auth/revocation-strategy', { token: adm }); assert.ok(r.body.gaps.some((g) => /No identity provider/.test(g)));
  assert.equal((await t.api('GET', '/v1/b9/auth/revocation-strategy', { token: t.jwt('inv1', 'invigilator', mfa) })).status, 403);
  const purge = await t.ctx.svc.b9TokenRevocation.purgeExpired(); assert.ok('revocations' in purge);
});
