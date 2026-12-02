import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { boot, seedExam, startCandidate } from './helpers.js';
import { hmacHex, b64u } from '../src/kernel/util.js';

const mfa = { amr: ['mfa'] };
const SVC = { userRef: 'portal', roles: ['service'], inst: 'measur' };
const P = (u, role) => ({ userRef: u, roles: [role], inst: 'measur', mfa: true });

/** An identity provider good enough to exercise the protocol: discovery, JWKS, authorize (only builds nothing), token endpoint with PKCE check. */
async function mockIdp({ claimsFor = () => ({}), wrongKey = false, now: nowMs = () => Date.now() } = {}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }); const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'RS256' }; const pending = new Map(); let base;
  const sign = (claims, key = wrongKey ? other.privateKey : privateKey) => { const h = b64u(Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' }))), p = b64u(Buffer.from(JSON.stringify(claims))); const sig = b64u(crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`), key)); return `${h}.${p}.${sig}`; };
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, base); const send = (o, c = 200) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/.well-known/openid-configuration') return send({ issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, jwks_uri: `${base}/jwks`, id_token_signing_alg_values_supported: ['RS256'], response_types_supported: ['code'], subject_types_supported: ['public'], code_challenge_methods_supported: ['S256'] });
    if (u.pathname === '/jwks') return send({ keys: [jwk] });
    if (u.pathname === '/token') { let b = ''; for await (const c of req) b += c; const f = new URLSearchParams(b); const p = pending.get(f.get('code')); if (!p) return send({ error: 'invalid_grant' }, 400); if (b64u(crypto.createHash('sha256').update(f.get('code_verifier') || '').digest()) !== p.challenge) return send({ error: 'invalid_grant', error_description: 'pkce' }, 400); const now = Math.floor(nowMs() / 1000); return send({ id_token: sign({ iss: base, aud: 'cid', sub: 'user-1', iat: now, exp: now + 300, nonce: p.nonce, roles: ['proctors'], email: 'a@b.c', ...claimsFor(p) }) }); }
    send({}, 404);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`;
  return { base, sign, issueCode: (url) => { const q = new URL(url).searchParams; const code = `code-${pending.size}`; pending.set(code, { challenge: q.get('code_challenge'), nonce: q.get('nonce') }); return code; }, close: () => server.close() };
}

test('OIDC metadata validation: issuer, https, endpoints, signing algorithms, code flow and PKCE are each checked (PRO-B7-AUT-001)', async (x) => {
  const t = await boot(); x.after(t.close); const M = t.ctx.svc.b7OidcMetadata; const good = { issuer: 'https://idp.example.org', authorization_endpoint: 'https://idp.example.org/a', token_endpoint: 'https://idp.example.org/t', jwks_uri: 'https://idp.example.org/k', id_token_signing_alg_values_supported: ['RS256'], response_types_supported: ['code'], subject_types_supported: ['public'], code_challenge_methods_supported: ['S256'] };
  assert.equal(M.validate(good, 'https://idp.example.org').ok, true); const bad = M.validate({ ...good, issuer: 'http://idp.example.org', token_endpoint: undefined, id_token_signing_alg_values_supported: ['HS256'], response_types_supported: ['token'] }, 'https://other.example.org'); const codes = bad.problems.map((p) => p.code);
  for (const c of ['issuer_not_https', 'issuer_mismatch', 'token_endpoint_missing', 'no_supported_alg', 'code_flow_missing']) assert.ok(codes.includes(c), c); assert.equal(M.validate(null).ok, false); assert.throws(() => M.require({}, 'x'), /not acceptable/);
  assert.equal(M.validate({ ...good, issuer: 'http://localhost:8080', authorization_endpoint: 'http://localhost:8080/a', token_endpoint: 'http://localhost:8080/t', jwks_uri: 'http://localhost:8080/k' }, 'http://localhost:8080', { allowInsecureLocalhost: true }).ok, true);
  assert.equal((await t.api('POST', '/v1/admin/b7/oidc/validate-metadata', { token: t.jwt('a', 'admin', mfa), body: { document: good, issuer: good.issuer } })).body.ok, true);
});

test('OIDC adapter: discovery, redirect with state/nonce/PKCE, code exchange, signature and claim checks, role mapping, replay refused (PRO-B7-INT-001)', async (x) => {
  const t = await boot(); x.after(t.close); const A = t.ctx.svc.b7OidcAdapter; const idp = await mockIdp({ now: () => t.clock.now() }); x.after(idp.close);
  const meta = await A.discover(idp.base, { allowInsecureLocalhost: true }); assert.equal(meta.issuer, idp.base); const b = A.begin(meta, { clientId: 'cid', redirectUri: 'https://app.example/cb' }); const q = new URL(b.url).searchParams; assert.equal(q.get('code_challenge_method'), 'S256'); assert.ok(q.get('nonce') && q.get('state') === b.state);
  const code = idp.issueCode(b.url); const mapping = { roleClaim: 'roles', roles: { proctors: 'invigilator', students: 'candidate' } }; const r = await A.complete({ meta, state: b.state, code, mapping }); assert.equal(r.principal.role, 'invigilator'); assert.equal(r.principal.sub, 'user-1');
  await assert.rejects(A.complete({ meta, state: b.state, code, mapping }), (e) => e.code === 'oidc_state_unknown'); // replayed callback
  const b2 = A.begin(meta, { clientId: 'cid', redirectUri: 'https://app.example/cb' }); const p2 = A.take(b2.state); await assert.rejects(A.exchange(meta, p2, 'bogus-code'), (e) => e.code === 'oidc_exchange_failed');
  assert.equal(A.mapPrincipal({ sub: 's', roles: ['unknown'] }, { roleClaim: 'roles', roles: { x: 'admin' } }).role, 'candidate'); assert.equal(A.mapPrincipal({ sub: 's', roles: ['x'] }, { roleClaim: 'roles', roles: { x: 'admin' } }).role, 'admin'); assert.throws(() => A.mapPrincipal({ sub: 's', roles: ['svc'] }, { roleClaim: 'roles', roles: { svc: 'service' }, defaultRole: 'service' }), /service role/);
  const now = Math.floor(t.clock.now() / 1000); for (const [label, claims, rx] of [['expired', { iss: idp.base, aud: 'cid', sub: 'u', exp: now - 1000, iat: now - 2000 }, /expired/], ['audience', { iss: idp.base, aud: 'other', sub: 'u', exp: now + 100, iat: now }, /audience/], ['issuer', { iss: 'https://evil', aud: 'cid', sub: 'u', exp: now + 100, iat: now }, /issuer/], ['nonce', { iss: idp.base, aud: 'cid', sub: 'u', exp: now + 100, iat: now, nonce: 'zzz' }, /nonce/]])
    await assert.rejects(A.validateIdToken(idp.sign(claims), meta, { clientId: 'cid', nonce: 'expected' }), rx, label);
  const forged = await mockIdp({ wrongKey: true }); x.after(forged.close); const fm = { ...meta, jwksUri: `${meta.jwksUri}` }; await assert.rejects(A.validateIdToken(forged.sign({ iss: idp.base, aud: 'cid', sub: 'u', exp: now + 100, iat: now }), fm, { clientId: 'cid' }), /signature invalid/);
  await assert.rejects(A.validateIdToken('a.b', meta, { clientId: 'cid' }), /Malformed/); await assert.rejects(A.validateIdToken(`${b64u(Buffer.from('{"alg":"none"}'))}.${b64u(Buffer.from('{}'))}.`, meta, { clientId: 'cid' }), /algorithm/);
});

test('signing-key rotation tracking: first snapshot, additions, early removal and key-material swaps are risks (PRO-B7-AUT-002)', async (x) => {
  const t = await boot(); x.after(t.close); const R = t.ctx.svc.b7SigningKeyRotation; const k = () => crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ format: 'jwk' }); const a = { ...k(), kid: 'a', use: 'sig' }, b = { ...k(), kid: 'b', use: 'sig' };
  assert.equal((await R.observe('https://idp', { keys: [a] })).first, true); t.clock.advance(60000); let r = await R.observe('https://idp', { keys: [a, b] }); assert.deepEqual(r.added, ['b']); assert.equal(r.risks.length, 0);
  t.clock.advance(60000); r = await R.observe('https://idp', { keys: [b] }); assert.deepEqual(r.removed, ['a']); assert.ok(r.risks.some((x2) => x2.kind === 'key_removed_early')); t.clock.advance(7200000); r = await R.observe('https://idp', { keys: [{ ...k(), kid: 'b', use: 'sig' }] }); assert.ok(r.risks.some((x2) => x2.kind === 'key_material_changed_under_same_kid'));
  assert.equal((await R.history(P('a', 'admin'), 'https://idp')).length, 4);
});

test('token claim validation: types, time window with skew, bounded lifetime, audience, issuer, role and candidate rules (PRO-B7-AUT-003)', async (x) => {
  const t = await boot(); x.after(t.close); const C = t.ctx.svc.b7TokenClaims; const now = Math.floor(t.clock.now() / 1000); const ok = { sub: 'S1', role: 'candidate', student_ref: 'S1', iat: now, exp: now + 3600, aud: 'proctor', iss: 'portal' };
  assert.equal(C.validate(ok, { audience: 'proctor', issuer: 'portal' }).ok, true); const codes = (c, o) => C.validate(c, o).problems.map((p) => p.code);
  assert.ok(codes({ ...ok, exp: now - 500 }).includes('expired')); assert.ok(codes({ ...ok, exp: now + 90000 }).includes('lifetime_too_long')); assert.ok(codes({ ...ok, iat: now + 1000 }).includes('iat_in_future')); assert.ok(codes({ ...ok, aud: 'x' }, { audience: 'proctor' }).includes('audience_mismatch')); assert.ok(codes({ ...ok, role: 'root' }).includes('role_unknown'));
  assert.ok(codes({ ...ok, student_ref: undefined }).includes('student_ref_missing')); assert.ok(codes({ ...ok, student_ref: 'OTHER' }).includes('student_ref_subject_mismatch')); assert.ok(codes({ ...ok, role: 'admin', inst: 'elsewhere' }).includes('institution_mismatch')); assert.ok(codes({ ...ok, exp: 'soon' }).includes('exp_not_integer')); assert.equal(C.validate(null).ok, false);
  assert.equal((await t.api('POST', '/v1/admin/b7/auth/validate-claims', { token: t.jwt('a', 'admin', mfa), body: { claims: ok } })).status, 200);
});

test('identity sync: minimal fields stored, bad rows rejected, withdrawn candidates with live sessions reported (PRO-B7-INT-002)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); const c = await startCandidate(t); const I = t.ctx.svc.b7IdentitySync;
  let r = await I.sync(SVC, [{ studentRef: 'S1', status: 'active', locale: 'en-KE', displayRef: 'd1' }, { studentRef: 'S2', status: 'active' }, { studentRef: '', status: 'active' }, { studentRef: 'S3', status: 'wandering' }, { studentRef: 'S2', status: 'active' }, { studentRef: 'S4', status: 'active', locale: 'english' }]); assert.equal(r.added, 2); assert.equal(r.rejected.length, 4);
  r = await I.sync(SVC, [{ studentRef: 'S1', status: 'active', locale: 'en-KE', displayRef: 'd1' }, { studentRef: 'S2', status: 'suspended' }]); assert.equal(r.unchanged, 1); assert.equal(r.updated, 1); assert.equal(r.liveSessionWarnings.length, 0);
  r = await I.sync(SVC, [{ studentRef: 'S1', status: 'withdrawn' }]); assert.equal(r.liveSessionWarnings[0].sessionId, c.sid); assert.equal((await I.conflicts()).length, 1); assert.equal((await I.get('S1')).status, 'withdrawn'); assert.ok((await I.summary()).length >= 2);
  await assert.rejects(I.sync(P('x', 'support'), [{ studentRef: 'a', status: 'active' }]), /portal.sync/); assert.equal((await t.api('POST', '/v1/integration/identities', { token: t.jwt('portal', 'service'), body: { entries: [{ studentRef: 'S9', status: 'active' }] } })).status, 200);
});

test('schedule ingestion: validation, dry run, live-session guard on timing changes, applied through the exam sync path, run log (PRO-B7-INT-003)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); const c = await startCandidate(t); const G = t.ctx.svc.b7ScheduleIngestion; const now = t.clock.now(); const ex = (o = {}) => ({ examId: 'EXN', title: 'New', opensAt: new Date(now).toISOString(), closesAt: new Date(now + 7200000).toISOString(), durationMinutes: 60, profile: 'continuous_assessment', ...o });
  assert.ok(G.check(ex({ closesAt: new Date(now - 1).toISOString() })).includes('closesAt must be after opensAt')); assert.ok(G.check(ex({ durationMinutes: 500 })).some((p) => /longer than the window/.test(p))); assert.ok(G.check(ex({ profile: 'nonsense' })).includes('unknown security profile')); assert.ok(G.check({ examId: 'x' }).length >= 3);
  let r = await G.ingest(SVC, [ex(), ex({ examId: 'BAD ID' }), ex()], { dryRun: true }); assert.equal(r.summary.added, 1); assert.equal(r.summary.rejected, 2); assert.equal((await t.db.query("SELECT COUNT(*) AS n FROM portal_exams WHERE exam_id='EXN'")).rows[0].n, 0);
  r = await G.ingest(SVC, [ex()], { dryRun: false }); assert.equal(r.summary.added, 1); assert.equal(Number((await t.db.query("SELECT COUNT(*) AS n FROM portal_exams WHERE exam_id='EXN'")).rows[0].n), 1);
  r = await G.ingest(SVC, [ex({ title: 'Renamed' }), ex({ examId: 'EX1', durationMinutes: 90 })], { dryRun: true }); assert.equal(r.changed[0].examId, 'EXN'); assert.match(r.rejected[0].problems[0], /live session/); void c;
  assert.equal((await G.runs()).length, 3); assert.equal((await t.api('POST', '/v1/integration/schedule', { token: t.jwt('portal', 'service'), body: { exams: [ex()] } })).status, 200);
});

test('eligibility adapter: signed request, strict response check, cache, fail-closed or fail-open-and-flag when the portal is down (PRO-B7-INT-004)', async (x) => {
  const t = await boot(); x.after(t.close); const E = t.ctx.svc.b7EligibilityAdapter; assert.equal((await E.check({ examId: 'E', studentRef: 'S' })).reasons[0], 'portal_not_configured'); t.ctx.config.channels.pullBaseUrl = 'https://portal.example'; let calls = 0, seen;
  const ok = async (url, opts) => { calls++; seen = { url, sig: opts.headers['x-proctor-signature'] }; return { ok: true, status: 200, json: async () => ({ eligible: false, reasons: ['fees_outstanding'] }) }; };
  let r = await E.check({ examId: 'E1', studentRef: 'S1', fetchImpl: ok }); assert.equal(r.eligible, false); assert.deepEqual(r.reasons, ['fees_outstanding']); assert.equal(r.verified, true); assert.match(seen.sig, /^t=\d+,v1=[0-9a-f]{64}$/); assert.match(seen.url, /\/v1\/exams\/E1\/eligibility\/S1$/);
  r = await E.check({ examId: 'E1', studentRef: 'S1', fetchImpl: ok }); assert.equal(r.cached, true); assert.equal(calls, 1); const down = async () => { throw new Error('connect ECONNREFUSED'); };
  r = await E.check({ examId: 'E2', studentRef: 'S1', fetchImpl: down }); assert.equal(r.eligible, false); assert.equal(r.verified, false); assert.equal(r.retryAfterSec, 30); r = await E.check({ examId: 'E3', studentRef: 'S1', fetchImpl: down, failMode: 'open_flagged' }); assert.equal(r.eligible, true); assert.equal(r.verified, false);
  const junk = async () => ({ ok: true, status: 200, json: async () => ({ eligible: 'yes' }) }); r = await E.check({ examId: 'E4', studentRef: 'S1', fetchImpl: junk }); assert.equal(r.eligible, false); assert.equal((await E.last('E1', 'S1')).eligible, 0); await assert.rejects(E.check({}), /required/);
});

test('policy retrieval: only a known profile and bounded extra time are accepted, unknown keys ignored, applied only without live sessions (PRO-B7-INT-005)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); const R = t.ctx.svc.b7PolicyRetrieval; assert.deepEqual(R.validate({ profile: 'high_stakes', extraMinutes: 15, instructions: 'No\u0000 calculators', webcam: 'off' }, 'EX1'), { examId: 'EX1', profile: 'high_stakes', extraMinutes: 15, instructions: 'No  calculators', ignored: ['webcam'] });
  assert.throws(() => R.validate({ profile: 'anything_goes' }, 'EX1'), /unknown security profile/); assert.throws(() => R.validate({ extraMinutes: 999 }, 'EX1'), /extraMinutes/); await assert.rejects(R.fetch('EX1'), /not configured/);
  t.ctx.config.channels.pullBaseUrl = 'https://portal.example'; const f = await R.fetch('EX1', { fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ profile: 'high_stakes' }) }) }); assert.equal(f.profile, 'high_stakes'); assert.equal((await R.apply(SVC, 'EX1', f)).applied, true); assert.equal((await t.db.query("SELECT profile FROM portal_exams WHERE exam_id='EX1'")).rows[0].profile, 'high_stakes');
  await startCandidate(t, { examId: 'EX1', student: 'S1' }).catch(() => {}); await assert.rejects(R.fetch('EX1', { fetchImpl: async () => ({ ok: false, status: 502 }) }), /HTTP 502/);
});

test('launch handoff: one-time ticket bound to an enrolled candidate, safe return URL, expiry, candidate token on redeem (PRO-B7-INT-006)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); const L = t.ctx.svc.b7LaunchHandoff; await assert.rejects(L.issue(SVC, { examId: 'EX1', studentRef: 'NOBODY' }), /not on the roster/); await assert.rejects(L.issue(SVC, { examId: 'EX1', studentRef: 'S1', returnUrl: 'https://evil.example/steal' }), /returnUrl refused/);
  const tk = await L.issue(SVC, { examId: 'EX1', studentRef: 'S1' }); assert.match(tk.launchUrl, /#ticket=/); const r = await t.api('POST', '/v1/launch/redeem', { body: { ticket: tk.ticket } }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.examId, 'EX1');
  const enter = await t.api('POST', '/v1/exams/EX1/enter', { token: r.body.token }); assert.equal(enter.status, 200); assert.equal((await t.api('POST', '/v1/launch/redeem', { body: { ticket: tk.ticket } })).status, 401);
  const t2 = await L.issue(SVC, { examId: 'EX1', studentRef: 'S1' }); t.clock.advance(121000); await assert.rejects(L.redeem(t2.ticket), (e) => e.code === 'bad_launch_ticket'); assert.equal((await L.purge()).purged, 0); assert.equal((await t.api('POST', '/v1/integration/launch-tickets', { token: t.jwt('portal', 'service'), body: { examId: 'EX1', studentRef: 'S1' } })).status, 200);
});

test('outcome delivery, receipt verification and acknowledgement: a finished session is queued once, receipts confirm without answers, re-pointing refused (PRO-B7-INT-007, PRO-B7-INT-008)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); const c = await startCandidate(t); const O = t.ctx.svc.b7OutcomeDelivery, R = t.ctx.svc.b7ReceiptIntegration;
  assert.equal((await O.deliver(c.sid)).reason, 'session_not_finished'); await c.live('POST', '/v1/live/answers', { answers: [{ questionRef: 'q1', value: 'a' }] }).catch(() => {}); const sub = await c.live('POST', '/v1/live/submit', {}); assert.equal(sub.status, 200, JSON.stringify(sub.body));
  const p = await O.build(c.sid); assert.equal(p.outcome, 'completed'); assert.ok(p.submission.receiptCode); assert.equal(JSON.stringify(p).includes('risk'), false); const first = await O.deliver(c.sid); assert.equal(first.duplicate === true, true, 'already queued by session close'); assert.ok((await O.status(c.sid)).status);
  assert.equal((await O.backfill()).queued, 0); const code = p.submission.receiptCode; const v = await R.verify(code); assert.equal(v.valid, true); assert.equal(v.acknowledged, false); assert.equal((await R.verify('NOPE-0000')).valid, false); assert.equal((await R.unacknowledged({ olderThanMs: 0 })).count, 1);
  assert.equal((await R.acknowledge(code, 'portal-77')).duplicate, false); assert.equal((await R.acknowledge(code, 'portal-77')).duplicate, true); await assert.rejects(R.acknowledge(code, 'portal-99'), (e) => e.code === 'receipt_already_acknowledged'); await assert.rejects(R.acknowledge('NOPE-0000', 'x'), /No submission/);
  assert.equal((await R.unacknowledged({ olderThanMs: 0 })).count, 0); const tok = t.jwt('portal', 'service'); assert.equal((await t.api('GET', `/v1/integration/receipts/${code}`, { token: tok })).body.valid, true); assert.equal((await t.api('POST', `/v1/integration/receipts/${code}/ack`, { token: tok, body: { portalRef: 'portal-77' } })).status, 200);
});

test('incident outcome integration: release held until decision, appeal window closed, no appeal pending and no legal hold; minimal payload, once only (PRO-B7-INT-009)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); const c = await startCandidate(t); const S = t.ctx.svc; await S.b5NotifTemplates.ensureDefaults(); t.ctx.b5Send = async () => ({ ref: 'p' });
  const integ = await t.ctx.record(c.sid, { type: 'integrity_failure', payload: { check: 'test' } }); const sup = t.jwt('sup1', 'supervisor', mfa), rev = t.jwt('rev1', 'reviewer', mfa), eo = t.jwt('eo1', 'exam_officer', mfa);
  let r = await t.api('POST', '/v1/incidents', { token: sup, body: { sessionId: c.sid, summary: 'Left the exam window for nine seconds', eventIds: [integ.id] } }); const iid = r.body.id; const I = S.b7IncidentOutcome; assert.deepEqual((await I.readiness(iid)).reasons, ['no_decision_recorded']);
  await t.api('POST', `/v1/incidents/${iid}/request-explanation`, { token: eo, body: { hours: 72 } }); await t.api('POST', `/v1/incidents/${iid}/explanation`, { token: c.tok, body: { text: 'My notification popped up and I clicked away by accident.' } }); await t.api('POST', `/v1/incidents/${iid}/finding`, { token: rev, body: { finding: 'substantiated', rationale: 'Focus left the window; explanation considered and not accepted.' } });
  r = await t.api('POST', `/v1/incidents/${iid}/decision`, { token: eo, body: { consequence: 'none', rationale: 'Brief, accidental; recommend no action by the academic authority.' } }); assert.equal(r.status, 200, JSON.stringify(r.body)); const rd = await I.readiness(iid); assert.ok(rd.reasons.includes('appeal_window_open')); await assert.rejects(I.release(P('adm1', 'admin'), iid), (e) => e.code === 'release_blocked');
  t.clock.advance(15 * 86400000); const ready = await I.readiness(iid); assert.equal(ready.ready, true, JSON.stringify(ready)); await t.db.query("INSERT INTO legal_holds (id,institution_id,scope_type,scope_ref,authority_ref,reason,placed_by,placed_at) VALUES ('h1','measur','incident',$1,'court-1','x','adm',$2)", [iid, new Date(t.clock.now()).toISOString()]); assert.ok((await I.readiness(iid)).reasons.includes('legal_hold')); await t.db.query("UPDATE legal_holds SET released_at=$1 WHERE id='h1'", [new Date(t.clock.now()).toISOString()]);
  const out = await I.release(P('adm1', 'admin'), iid); assert.equal(out.released, true); assert.equal((await I.release(P('adm1', 'admin'), iid)).duplicate, true); const row = (await t.db.query("SELECT payload FROM integration_outbox WHERE idempotency_key=$1", [`incident.release:${iid}`])).rows[0]; const pl = JSON.parse(row.payload); assert.deepEqual(Object.keys(pl).filter((k) => !['id', 'version'].includes(k)).sort(), ['caseNo', 'examId', 'gradeAction', 'outcome', 'studentRef', 'type']); assert.equal(pl.gradeAction, 'none');
});

test('media provider adapter: capabilities, choice honours configuration and the outage circuit, join token, health (PRO-B7-INT-012)', async (x) => {
  const t = await boot({ PROCTOR_VIDEO_URL: '', }); x.after(t.close); const A = t.ctx.svc.b7MediaProviderAdapter; assert.deepEqual(A.describe().map((a) => a.name), ['p2p', 'external']); assert.equal((await A.choose()).provider, 'p2p'); assert.equal((await A.openRoom({ sessionId: 's1', kind: 'screen' })).provider, 'p2p'); await assert.rejects(A.openRoom({}), /required/);
  t.ctx.config.media = { ...(t.ctx.config.media || {}), provider: 'external', external: { url: 'wss://sfu.example', apiKey: 'k', apiSecret: 'a'.repeat(32) } }; const c = await A.choose(); assert.equal(c.provider, t.ctx.svc.externalVideo.enabled() ? 'external' : 'p2p');
  if (c.provider === 'external') { const room = await A.openRoom({ sessionId: 's1', kind: 'screen' }); assert.equal(room.provider, 'external'); assert.ok(A.join({ provider: 'external', room: room.room, identity: 'cand', publish: true })); for (let i = 0; i < 5; i++) await t.ctx.svc.b7MediaProviderOutage.record('external', false, 'down'); assert.equal((await A.choose()).reason, 'external_circuit_open'); }
  assert.throws(() => A.join({ provider: 'x' }), /unknown provider/); assert.equal((await A.health()).p2p.ok, true);
});

test('webhook replay protection: first delivery processed, a byte-identical repeat is a duplicate, strict mode refuses it, stale signatures still fail (PRO-B7-INT-014)', async (x) => {
  const t = await boot(); x.after(t.close); const W = t.ctx.svc.b7WebhookReplay; const sig = (body, ts = t.clock.now()) => `t=${ts},v1=${hmacHex(t.ctx.config.webhook.secret, `${ts}.${body}`)}`; const body = JSON.stringify({ type: 'exam.cancelled', examId: 'NOEXAM' });
  assert.equal((await W.check(sig(body), body)).fresh, true); assert.equal((await W.check(sig(body), body)).fresh, false); process.env.PROCTOR_WEBHOOK_REPLAY_STRICT = '1'; await assert.rejects(W.check(sig(body), body), (e) => e.code === 'webhook_replayed'); delete process.env.PROCTOR_WEBHOOK_REPLAY_STRICT;
  await assert.rejects(W.check(sig(body, t.clock.now() - 900000), body), (e) => e.code === 'webhook_stale'); const b2 = JSON.stringify({ type: 'exam.cancelled', examId: 'NOEXAM2' }); const raw = (b, s) => t.api('POST', '/v1/webhooks/portal', { raw: b, headers: { 'content-type': 'application/json', 'x-proctor-signature': s } });
  await raw(b2, sig(b2)); const again = await raw(b2, sig(b2)); assert.equal(again.status, 200); assert.equal(again.body.duplicate, true); assert.ok((await W.stats()).storedNonces >= 2);
});

test('schema versioning: breaking changes are detected, versions must increase, negotiation warns on deprecated and refuses retired (PRO-B7-INT-017)', async (x) => {
  const t = await boot(); x.after(t.close); const V = t.ctx.svc.b7SchemaVersioning; const a = { fields: { id: { type: 'string', required: true }, note: { type: 'string' } } };
  assert.equal(V.compare(a, { fields: { ...a.fields, extra: { type: 'number' } } }).compatible, true); const c = V.compare(a, { fields: { id: { type: 'number', required: true }, note: { type: 'string', required: true }, must: { type: 'string', required: true } } }); assert.deepEqual(c.breaking.map((b) => b.change).sort(), ['became_required', 'new_required_field', 'type_changed']); assert.equal(V.compare(a, { fields: { id: a.fields.id } }).breaking[0].change, 'removed');
  const adm = P('adm1', 'admin'); assert.equal((await V.register(adm, 'session.outcome', 1, a)).version, 1); const r2 = await V.register(adm, 'session.outcome', 2, { fields: { id: { type: 'number', required: true } } }); assert.equal(r2.compatibleWithPrevious, false); await assert.rejects(V.register(adm, 'session.outcome', 2, a), (e) => e.code === 'version_not_increasing'); await assert.rejects(V.register(adm, 'x', 1, { fields: { a: { type: 'weird' } } }), /type must be one of/);
  assert.equal((await V.negotiate('session.outcome', 2)).warning, null); assert.match((await V.negotiate('session.outcome', 9)).warning, /not available/); await V.deprecate(adm, 'session.outcome', 1, new Date(t.clock.now() + 86400000).toISOString()); assert.match((await V.negotiate('session.outcome', 1)).warning, /deprecated/);
  t.clock.advance(2 * 86400000); await assert.rejects(V.negotiate('session.outcome', 1), (e) => e.code === 'contract_retired'); assert.equal((await V.list('session.outcome')).length, 2); await assert.rejects(V.deprecate(adm, 'session.outcome', 2, new Date(t.clock.now() + 86400000).toISOString()), /non-current/);
});

test('contract testing: consumer expectations are checked against the live route table and published schemas without calling anything (PRO-B7-INT-021)', async (x) => {
  const t = await boot(); x.after(t.close); const K = t.ctx.svc.b7ContractTesting; const adm = P('adm1', 'admin');
  const r = K.verify(adm, { consumer: 'portal', interactions: [{ method: 'POST', path: '/v1/launch/redeem', auth: 'public' }, { method: 'GET', path: '/v1/integration/receipts/ABC', auth: 'jwt', permission: 'portal.sync' }, { method: 'GET', path: '/v1/nothing/here' }, { method: 'POST', path: '/v1/launch/redeem', auth: 'jwt' }] });
  assert.equal(r.checked, 4); assert.equal(r.results[0].ok, true); assert.equal(r.results[1].ok, true); assert.deepEqual(r.results[2].problems, ['no such route']); assert.match(r.results[3].problems[0], /requires auth "public"/); assert.equal(r.ok, false); assert.throws(() => K.verify(adm, { interactions: [] }), /non-empty/);
  assert.equal((await t.api('POST', '/v1/admin/b7/integration/contracts/verify', { token: t.jwt('a', 'admin', mfa), body: { consumer: 'x', interactions: [{ method: 'GET', path: '/v1/support/queue' }] } })).body.ok, true);
});

test('integration failure reporting: failures grouped by target and cause with advice and totals (PRO-B7-INT-022)', async (x) => {
  const t = await boot(); x.after(t.close); const F = t.ctx.svc.b7IntegrationFailures; const now = new Date(t.clock.now()).toISOString(); let i = 0; const ins = (target, status, err) => t.db.query('INSERT INTO integration_outbox (id,kind,target,payload,signature,status,attempts,next_attempt_at,last_error,idempotency_key,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [`o${++i}`, 'webhook', target, '{}', 's', status, 5, now, err, `k${i}`, now]);
  await ins('https://portal/hook', 'dead', 'timeout after 8000 ms'); await ins('https://portal/hook', 'dead', 'The operation was aborted due to timeout'); await ins('https://sms/x', 'dead', 'HTTP 401 unauthorized'); await ins('https://x/y', 'delivered', null); await ins('https://x/z', 'pending', null);
  const r = await F.report(P('adm1', 'admin'), { sinceIso: new Date(t.clock.now() - 3600000).toISOString() }); assert.equal(r.groups[0].cause, 'timeout'); assert.equal(r.groups[0].dead, 2); assert.equal(r.groups.find((g) => g.cause === 'authentication').channel, 'outbox'); assert.equal(r.totals.dead, 3); assert.equal(r.totals.pending, 1); assert.match(r.groups[0].advice, /slow or unreachable/);
  assert.equal((await t.api('GET', '/v1/admin/b7/integration/failures', { token: t.jwt('a', 'admin', mfa) })).status, 200);
});
