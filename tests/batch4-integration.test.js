import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import https from 'node:https';
import { boot, seedExam, startCandidate } from './helpers.js';
import { fakeSmtp, fakeHttp } from './fakes.js';
import { createPortal } from '../portal-reference/server.js';
import { resolveKeyEnv } from '../src/lib/kms.js';
import { startServer } from '../src/api/server.js';
import { validate, SCHEMAS } from '../src/api/schemas.js';

const mfa = { amr: ['mfa'] };
async function withPortal(x, over = {}) {
  const t = await boot(); x.after(t.close);
  const portal = createPortal({ proctorUrl: t.base, webhookSecret: 'w'.repeat(40), clock: () => t.clock.now(),
    users: { inv1: { password: 'pw', role: 'invigilator' }, adm: { password: 'pw', role: 'admin', mfa: true }, s1: { password: 'pw', role: 'candidate', studentRef: 'S1' } },
    exams: [{ examId: 'EX9', title: 'Pulled exam', opensAt: new Date(t.clock.now() - 60e3).toISOString(), closesAt: new Date(t.clock.now() + 7200e3).toISOString(), durationMinutes: 45, profile: 'continuous_assessment', questionRefs: ['q1', 'q2'], updatedAt: '2026-11-01T00:00:00.000Z' }],
    rosters: { EX9: [{ studentRef: 'S1' }, { studentRef: 'S2' }] }, contacts: { S1: { email: 'student1@example.test', phone: '+254700000001' } }, ...over });
  const url = await portal.listen(); x.after(portal.close);
  t.ctx.config.oidc = { issuer: url, jwksUrl: null }; t.ctx.config.channels.pullBaseUrl = url + '/api'; t.ctx.config.channels.contactUrl = url + '/api/contacts/{ref}'; t.ctx.config.webhook.url = url + '/webhooks/proctoring'; await t.ctx.svc.portalAuth.refreshKeys();
  return { t, portal, url };
}
const login = async (url, body) => (await fetch(url + '/login', { method: 'POST', body: JSON.stringify(body) })).json();

test('Vercel Web Analytics is injected into production HTML only (PRO-INTG-ANALYTICS)', async (x) => {
  const previous = process.env.VERCEL;
  x.after(() => { if (previous === undefined) delete process.env.VERCEL; else process.env.VERCEL = previous; });
  const t = await boot(); x.after(t.close);
  delete process.env.VERCEL;
  const local = await t.api('GET', '/app/g1.html');
  assert.equal(local.status, 200);
  assert.equal(local.body.includes('/_vercel/insights/script.js'), false);
  process.env.VERCEL = '1';
  const production = await t.api('GET', '/app/g1.html');
  assert.equal(production.status, 200);
  assert.ok(production.body.includes('/app/vercel-analytics-init.js'));
  assert.ok(production.body.includes('/_vercel/insights/script.js'));
  assert.match(production.headers.get('content-security-policy'), /script-src 'self'/);
  const bootstrap = await t.api('GET', '/app/vercel-analytics-init.js');
  assert.equal(bootstrap.status, 200);
  assert.match(bootstrap.body, /window\.va/);
});

test('OIDC: RS256 tokens from the portal are verified against its JWKS; wrong key, HS256 confusion and disabled HS256 are refused (PRO-ID-001)', async (x) => {
  const { t, portal, url } = await withPortal(x);
  assert.equal((await t.ctx.svc.portalAuth.refreshKeys()).keys, 1);
  const { token } = await login(url, { username: 'inv1', password: 'pw' });
  assert.equal((await t.api('GET', '/v1/message-templates', { token })).status, 200);
  // a token signed by some other RSA key with the same kid is refused
  const other = createPortal({ proctorUrl: t.base, webhookSecret: 'x'.repeat(40), clock: () => t.clock.now() }); x.after(other.close);
  const forged = other.sign({ sub: 'inv1', role: 'invigilator' }); assert.equal((await t.api('GET', '/v1/message-templates', { token: forged })).status, 401);
  // classic algorithm confusion: RS256 header but an HMAC "signature"
  const [h, p] = token.split('.'); const hmac = crypto.createHmac('sha256', JSON.stringify(portal.jwk)).update(`${h}.${p}`).digest('base64url');
  assert.equal((await t.api('GET', '/v1/message-templates', { token: `${h}.${p}.${hmac}` })).status, 401);
  // an HS256 header over the same payload is refused when shared-secret tokens are off
  t.ctx.config.jwt.allowHs256 = false; assert.equal((await t.api('GET', '/v1/message-templates', { token: t.jwt('inv1', 'invigilator') })).status, 401);
  assert.equal((await t.api('GET', '/v1/message-templates', { token })).status, 200);
  // a failed key refresh keeps the old keys (an IdP outage must not lock staff out)
  t.ctx.config.oidc = { issuer: 'http://127.0.0.1:1', jwksUrl: null }; await assert.rejects(t.ctx.svc.portalAuth.refreshKeys());
  assert.equal((await t.api('GET', '/v1/message-templates', { token })).status, 200);
  assert.equal(t.ctx.svc.portalAuth.keyStatus().keys, 1);
});

test('MFA: enrolment, one-time codes, lockout, portal login with TOTP, standalone token upgrade and admin reset (PRO-SEC-002)', async (x) => {
  const { t, url } = await withPortal(x);
  await t.ctx.svc.portalAuth.refreshKeys();
  const first = t.jwt('adm', 'admin'); // first factor only: no amr
  assert.equal((await t.api('GET', '/v1/health', { token: first })).status, 403); // privileged role needs MFA
  let r = await t.api('POST', '/v1/mfa/enrol', { token: first }); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.otpauthUri, /^otpauth:\/\/totp\//); assert.match(r.body.qrSvg, /<svg[^>]+role="img"[^>]+aria-label/); const secret = r.body.secret;
  const row = (await t.db.query('SELECT secret_enc FROM mfa_enrolments')).rows[0]; assert.ok(!row.secret_enc.includes(secret), 'secret must be stored encrypted');
  assert.equal((await t.api('POST', '/v1/mfa/confirm', { token: first, body: { code: '000000' } })).status, 403);
  const code = t.ctx.svc.mfa.totpFor(secret);
  assert.equal((await t.api('POST', '/v1/mfa/confirm', { token: first, body: { code } })).status, 200);
  assert.equal((await t.api('POST', '/v1/mfa/enrol', { token: first })).status, 409); // cannot silently re-enrol
  // the same code cannot be used twice (replay)
  assert.equal((await t.api('POST', '/v1/mfa/upgrade', { token: first, body: { code } })).status, 403);
  t.clock.advance(30e3); const c2 = t.ctx.svc.mfa.totpFor(secret);
  r = await t.api('POST', '/v1/mfa/upgrade', { token: first, body: { code: c2 } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await t.api('GET', '/v1/health', { token: r.body.token })).status, 200);
  // portal login: password alone is refused for an MFA user, with the code it yields amr=mfa
  assert.equal((await fetch(url + '/login', { method: 'POST', body: JSON.stringify({ username: 'adm', password: 'pw' }) })).status, 401);
  t.clock.advance(30e3); const c3 = t.ctx.svc.mfa.totpFor(secret);
  const ok = await login(url, { username: 'adm', password: 'pw', totp: c3 }); assert.ok(ok.token);
  assert.equal((await t.api('GET', '/v1/health', { token: ok.token })).status, 200);
  // lockout after repeated wrong codes, then administrator reset and fresh enrolment
  for (let i = 0; i < 5; i++) await t.api('POST', '/v1/mfa/upgrade', { token: first, body: { code: '111111' } });
  t.clock.advance(30e3); assert.equal((await t.api('POST', '/v1/mfa/upgrade', { token: first, body: { code: t.ctx.svc.mfa.totpFor(secret) } })).body.error.code, 'mfa_locked');
  assert.equal((await t.api('POST', '/v1/mfa/reset', { token: t.jwt('root', 'admin', mfa), body: { userRef: 'adm', reason: 'lost phone' } })).status, 200);
  assert.equal((await t.api('POST', '/v1/mfa/enrol', { token: first })).status, 200);
  assert.ok((await t.ctx.svc.auditLog.query({ targetType: 'user', targetId: 'adm' })).some((e) => e.action === 'mfa.reset'));
});

test('delivery channels: e-mail over SMTP with AUTH, SMS/pager/help-desk over HTTP; contact details come from the portal per message; step-up codes are never queued (PRO-INTG-007, 006, ADM-014, ID-009)', async (x) => {
  const { t, portal } = await withPortal(x);
  const smtp = fakeSmtp(); const port = await smtp.listen(); x.after(smtp.close);
  const sms = fakeHttp(); const smsUrl = await sms.listen(); x.after(sms.close);
  const pager = fakeHttp(); const pagerUrl = await pager.listen(); x.after(pager.close);
  const desk = fakeHttp(); const deskUrl = await desk.listen(); x.after(desk.close);
  Object.assign(t.ctx.config.channels, { smtpUrl: `smtp://mailer:secret@127.0.0.1:${port}?starttls=off`, mailFrom: 'proctoring@measur.example', opsEmail: 'ops@measur.example', supportEmail: 'support@measur.example',
    smsUrl: smsUrl + '/send', smsToken: 'tok', smsTemplate: { to: '{{to}}', message: '{{text}}' }, pagerUrl: pagerUrl + '/page', helpdeskUrl: deskUrl + '/tickets', helpdeskToken: 'hd' });
  await seedExam(t); const c = await startCandidate(t);
  await t.ctx.svc.notifications.notifyCandidate({ studentRef: 'S1', template: 'warning_issued' });
  const out = await t.ctx.svc.webhooks.deliverDue({ fetchImpl: globalThis.fetch }); assert.equal(out.failed + out.dead, 0, JSON.stringify(out));
  const mail = smtp.messages.find((m) => m.to.includes('student1@example.test')); assert.ok(mail, 'candidate e-mail delivered');
  assert.match(smtp.text(mail), /proctoring warning/); assert.equal(mail.from, 'proctoring@measur.example');
  assert.deepEqual(JSON.parse(sms.calls[0].body), { to: '+254700000001', message: smtp.text(mail) }); assert.equal(sms.calls[0].headers.authorization, 'Bearer tok');
  assert.ok(portal.state.contactLookups.includes('S1'));
  // ops alert reaches the pager and ops mailbox; a ticket reaches the help desk and the support mailbox
  await t.ctx.svc.opsAlerts.raise('storage', 'disk', { freePct: 3 }); await t.ctx.svc.supportTickets.open({ sessionId: c.sid, kind: 'camera', summary: 'camera keeps dropping' });
  await t.ctx.svc.webhooks.deliverDue({ fetchImpl: globalThis.fetch });
  assert.match(JSON.parse(pager.calls[0].body).subject, /storage/); assert.ok(smtp.messages.some((m) => m.to.includes('ops@measur.example')));
  assert.match(JSON.parse(desk.calls[0].body).subject, /camera/); assert.ok(smtp.messages.some((m) => m.to.includes('support@measur.example')));
  assert.ok(!/evidenceId|evidence_id|snapshot/i.test(desk.calls[0].body));
  // step-up: delivered out of band and NOT returned; the code is in no outbox row
  const inv = t.jwt('eo1', 'exam_officer', mfa);
  const before = smtp.messages.length; const su = await t.api('POST', `/v1/sessions/${c.sid}/stepup/issue`, { token: inv }); assert.equal(su.status, 200, JSON.stringify(su.body));
  assert.equal(su.body.code, undefined); assert.equal(su.body.delivered.email, true);
  const sent = smtp.text(smtp.messages[before]); const code = /code is (\d{6})/.exec(sent)[1];
  const outbox = (await t.db.query('SELECT payload FROM integration_outbox')).rows.map((r) => (typeof r.payload === 'string' ? r.payload : JSON.stringify(r.payload))).join('');
  assert.ok(!outbox.includes(code), 'step-up code must not be persisted in the outbox');
  assert.equal((await t.api('POST', `/v1/sessions/${c.sid}/stepup/verify`, { token: c.tok, body: { challengeId: su.body.challengeId, code } })).status, 200);
  // no channel configured -> the code comes back to the invigilator to read out (documented fallback)
  t.ctx.config.channels.contactUrl = null; const su2 = await t.api('POST', `/v1/sessions/${c.sid}/stepup/issue`, { token: inv }); assert.match(su2.body.code, /^\d{6}$/);
  // header injection in a subject is refused, a failing SMTP login is an error (retried by the outbox), not a silent success
  const { sendMail } = await import('../src/lib/smtp.js');
  await assert.rejects(sendMail({ url: `smtp://mailer:secret@127.0.0.1:${port}?starttls=off`, from: 'a@b.c', to: 'd@e.f', subject: 'x\r\nBcc: z@z.z', text: 't' }), /injection/);
  await assert.rejects(sendMail({ url: `smtp://mailer:wrong@127.0.0.1:${port}?starttls=off`, from: 'a@b.c', to: 'd@e.f', subject: 's', text: 't' }), /535/);
});

test('portal pull + exam-engine hand-off: exams and rosters are pulled with signed requests, submissions are fetched and re-hashed by the portal (PRO-INTG-002, 003, 004, 005, SES-006)', async (x) => {
  const { t, portal } = await withPortal(x);
  const r = await t.ctx.svc.portalPull.runAll(); assert.equal(r.exams.upserted, 1); assert.deepEqual(Object.keys(r.rosters), ['EX9']);
  assert.equal((await t.db.query("SELECT COUNT(*) AS n FROM portal_roster WHERE exam_id='EX9'")).rows[0].n, 2);
  assert.equal((await t.ctx.svc.portalPull.status()).state.find((s) => s.resource === 'exams').cursor, '2026-11-01T00:00:00.000Z');
  // an unsigned pull is refused by the portal, so a failing portal surfaces as an error and an ops alert rather than silently stale data
  t.ctx.config.webhook.secret = 'q'.repeat(40); await assert.rejects(t.ctx.svc.portalPull.pullExams(), /HTTP 401/); t.ctx.config.webhook.secret = 'w'.repeat(40);
  // full hand-off through the real outbox and webhook delivery
  const c = await startCandidate(t, { examId: 'EX9', student: 'S1' });
  await c.live('PUT', '/v1/live/answers', { questionRef: 'q1', answer: { text: 'first' }, revision: 1 }); await c.live('PUT', '/v1/live/answers', { questionRef: 'q1', answer: { text: 'final' }, revision: 2 });
  await c.live('PUT', '/v1/live/answers', { questionRef: 'q2', answer: 'B', revision: 1 });
  const sub = await c.live('POST', '/v1/live/submit'); assert.equal(sub.status, 200, JSON.stringify(sub.body));
  await t.ctx.svc.webhooks.deliverDue({ fetchImpl: globalThis.fetch });
  const ev = portal.state.events.find((e) => e.type === 'submission.accepted'); assert.ok(ev, 'portal received the signed webhook');
  const got = portal.state.submissions[0]; assert.equal(got.ok, true, 'portal re-hash matches what the candidate was told'); assert.equal(got.receiptCode, sub.body.receiptCode);
  assert.deepEqual(got.answers.map((a) => [a.questionRef, a.revision]), [['q1', 2], ['q2', 1]]);
  // another institution's service token cannot read it, and an unsubmitted session is a conflict
  assert.equal((await t.api('GET', `/v1/sessions/${c.sid}/submission`, { token: t.jwt('x', 'invigilator') })).status, 403);
  const list = await t.api('GET', '/v1/exams/EX9/submissions', { token: portal.serviceToken() }); assert.equal(list.body.submissions.length, 1);
  // tampered / replayed webhook is refused by the portal
  const raw = JSON.stringify(ev); const res = await fetch(t.ctx.config.webhook.url, { method: 'POST', body: raw, headers: { 'x-proctor-signature': 't=1,v1=' + '0'.repeat(64) } }); assert.equal(res.status, 401);
});

test('contract: requests are validated against the published schemas after authentication, and the OpenAPI document carries them (PRO-INTG-001)', async (x) => {
  const t = await boot(); x.after(t.close); const svc = t.jwt('portal', 'service');
  assert.equal((await t.api('POST', '/v1/sync/exams', { body: { examId: 'X' } })).status, 401); // nothing is revealed before authentication
  const bad = await t.api('POST', '/v1/sync/exams', { token: svc, body: { examId: 'X', title: 'T', opensAt: 'now', closesAt: 'later', durationMinutes: 0 } });
  assert.equal(bad.status, 400); assert.ok(bad.body.error.details.problems.some((p) => /durationMinutes/.test(p)), JSON.stringify(bad.body));
  const doc = (await t.api('GET', '/v1/integration/contract', { token: svc })).body;
  assert.equal(doc.paths['/v1/sync/exams'].post.requestBody.content['application/json'].schema.$ref, '#/components/schemas/Exam');
  assert.ok(doc.components.schemas.Submission && doc.paths['/v1/sessions/{id}/submission'].get.responses[200].content);
  assert.deepEqual(validate({ entries: [{}] }, SCHEMAS['POST /v1/sync/exams/:examId/roster'].body), ['body.entries[0].studentRef is required']);
});

test('key custody: file provider refuses group-readable key files; Vault provider reads KV v2; wrong answers fail closed (PRO-SEC-021)', async (x) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-')); const f = path.join(dir, 'keys.json');
  const doc = { keys: { k2: Buffer.alloc(32, 9).toString('base64') }, active: 'k2' }; fs.writeFileSync(f, JSON.stringify(doc), { mode: 0o600 });
  const env = await resolveKeyEnv({ PROCTOR_KEY_PROVIDER: 'file', PROCTOR_KEY_FILE: f }); assert.equal(env.PROCTOR_ACTIVE_KEY, 'k2');
  fs.chmodSync(f, 0o644); await assert.rejects(resolveKeyEnv({ PROCTOR_KEY_PROVIDER: 'file', PROCTOR_KEY_FILE: f }), /must not be readable/);
  const vault = fakeHttp((req) => (req.headers['x-vault-token'] === 'vt' ? [200, { data: { data: doc } }] : [403, { errors: ['denied'] }])); const addr = await vault.listen(); x.after(vault.close);
  const v = await resolveKeyEnv({ PROCTOR_KEY_PROVIDER: 'vault', VAULT_ADDR: addr, PROCTOR_VAULT_PATH: 'secret/data/proctor', VAULT_TOKEN: 'vt' }); assert.equal(JSON.parse(v.PROCTOR_KEYS).k2, doc.keys.k2);
  await assert.rejects(resolveKeyEnv({ PROCTOR_KEY_PROVIDER: 'vault', VAULT_ADDR: addr, PROCTOR_VAULT_PATH: 'x', VAULT_TOKEN: 'nope' }), /HTTP 403/);
  await assert.rejects(resolveKeyEnv({ PROCTOR_KEY_PROVIDER: 'carrier-pigeon' }), /unknown/);
});

test('TLS: the server terminates TLS itself when a key and certificate are configured and then marks requests secure (PRO-SEC-004)', async (x) => {
  try { execFileSync('openssl', ['version'], { stdio: 'ignore' }); } catch { x.skip('OpenSSL CLI unavailable; TLS integration test requires it'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-')); const key = path.join(dir, 'k.pem'), cert = path.join(dir, 'c.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=localhost'], { stdio: 'ignore' });
  const t = await boot({ PROCTOR_REQUIRE_HTTPS: '1' }); x.after(t.close); t.ctx.config.tls = { keyFile: key, certFile: cert }; t.ctx.config.port = 0;
  const srv = await startServer(t.ctx); x.after(() => srv.close());
  const res = await new Promise((resolve, reject) => https.get({ host: '127.0.0.1', port: srv.address().port, path: '/healthz', rejectUnauthorized: false }, (r) => { let b = ''; r.on('data', (d) => (b += d)); r.on('end', () => resolve({ status: r.statusCode, headers: r.headers, body: b })); }).on('error', reject));
  assert.equal(res.status, 200); assert.match(res.headers['strict-transport-security'], /max-age/);
  assert.equal((await t.api('GET', '/healthz')).status, 426); // plain HTTP is refused while HTTPS is required
});
