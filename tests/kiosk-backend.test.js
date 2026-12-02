import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam } from './helpers.js';
import { enterOnly } from './g3-helpers.js';
import { KeyRing } from '../kiosk/src/core/crypto.js';
import { EventLogger } from '../kiosk/src/core/event-log.js';
import { Bus } from '../kiosk/src/core/bus.js';

const INSTANCE = { instanceId: 'inst-aaaaaaaa', version: '1.0.0', platform: 'windows', arch: 'x64', fingerprint: 'fp-machine-1' };
const REPORT = {
  checks: ['integrity', 'displays', 'processes', 'clock', 'media', 'vm'].map((id) => ({ id, status: 'pass' })),
  media: { video: { label: 'cam' }, audio: { label: 'mic' } }, bandwidth: { kbps: 2000 }, kiosk: { chrome: '130.0.0.0' },
};

async function readyWithConsent(t) {
  await seedExam(t);
  const c = await enterOnly(t, 'S1');
  let r = await t.api('GET', `/v1/sessions/${c.sid}/notice`, { token: c.tok });
  r = await t.api('POST', `/v1/sessions/${c.sid}/consent`, { token: c.tok, body: { noticeHash: r.body.hash, acknowledgements: r.body.requiredAcknowledgements } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return c;
}
const token = (url) => new URL(url).searchParams.get('lt');

async function launch(t, c, instance = INSTANCE) {
  const link = await t.api('POST', `/v1/sessions/${c.sid}/kiosk-launch`, { token: c.tok });
  assert.equal(link.status, 200, JSON.stringify(link.body));
  const hs = await t.api('POST', '/v1/kiosk/handshake', { body: { launchToken: token(link.body.url), instance } });
  return { link: link.body, hs };
}

test('launch link, handshake and signed policy verify with the kiosk\'s own KeyRing', async () => {
  const t = await boot();
  try {
    const c = await readyWithConsent(t);
    const { link, hs } = await launch(t, c);
    assert.match(link.url, /^measur-kiosk:\/\/start\?lt=/);
    assert.equal(hs.status, 200, JSON.stringify(hs.body));
    const ring = new KeyRing(t.ctx.svc.kioskSigning.publicKeys(), { now: () => t.clock.now() });
    const pol = ring.open(hs.body.policyDoc, { type: 'kiosk-policy' });
    assert.equal(pol.sid, c.sid);
    assert.ok(pol.examUrl.includes('kiosk=1'));
    assert.equal(hs.body.sessionId, c.sid);
    // a tampered document must fail
    const bad = JSON.parse(JSON.stringify(hs.body.policyDoc)); bad.payload.examUrl = 'https://evil.example/';
    assert.throws(() => ring.open(bad, { type: 'kiosk-policy' }));
    // the wrong document type must fail
    assert.throws(() => ring.open(hs.body.policyDoc, { type: 'exit' }));
  } finally { await t.close(); }
});

test('an unknown or foreign launch token is refused, and a second machine cannot take the session', async () => {
  const t = await boot();
  try {
    const c = await readyWithConsent(t);
    let r = await t.api('POST', '/v1/kiosk/handshake', { body: { launchToken: 'nope', instance: INSTANCE } });
    assert.equal(r.status, 401);
    const { hs } = await launch(t, c);
    assert.equal(hs.status, 200);
    const other = await launch(t, c, { ...INSTANCE, instanceId: 'inst-bbbbbbbb', fingerprint: 'fp-OTHER' });
    assert.equal(other.hs.status, 403);
    assert.equal(other.hs.body.error.code, 'machine_mismatch');
  } finally { await t.close(); }
});

test('preflight → start → chained events → exit flow', async () => {
  const t = await boot();
  try {
    const c = await readyWithConsent(t);
    const { hs } = await launch(t, c);
    const ticket = hs.body.ticket;
    // a failing check is reported back, not hidden
    let r = await t.api('POST', '/v1/kiosk/preflight', { body: { ticket, report: { ...REPORT, checks: REPORT.checks.map((k) => (k.id === 'displays' ? { id: 'displays', status: 'fail', detail: '2 screens' } : k)) } } });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, false);
    assert.equal(r.body.failed[0].id, 'displays');
    r = await t.api('POST', '/v1/kiosk/preflight', { body: { ticket, report: REPORT } });
    assert.equal(r.body.ok, true, JSON.stringify(r.body));
    r = await t.api('POST', '/v1/kiosk/start', { body: { ticket, traits: { screen: '1920x1080' } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.token && r.body.signingKey && r.body.renewSecret);
    assert.ok(r.body.remainingMs > 0);
    const live = t.live(r.body);

    // events: the kiosk's own logger produces the chain
    const logger = new EventLogger({ bus: new Bus(), clock: { now: () => t.clock.now() }, instanceId: INSTANCE.instanceId });
    logger.arm({ logKey: hs.body.logKey, sessionId: c.sid });
    logger.append('kiosk_started', { v: 1 });
    logger.append('kiosk_shortcut_blocked', { combo: 'Alt+Tab' });
    logger.append('kiosk_process_blocked', { name: 'obs64' });
    const recs = logger.memory.slice();
    assert.equal(recs.length, 3);
    r = await live('POST', '/v1/live/kiosk/events', { fromSeq: 1, prevHash: recs[0].prev, events: recs, instanceId: INSTANCE.instanceId });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.accepted, [1, 2, 3]);
    // replay is idempotent
    r = await live('POST', '/v1/live/kiosk/events', { events: recs, instanceId: INSTANCE.instanceId });
    assert.deepEqual(r.body.duplicates, [1, 2, 3]);
    // next batch must continue the chain
    logger.append('kiosk_focus_lost', {});
    const rec4 = logger.memory[3];
    const forged = { ...rec4, payload: { forged: true } };
    r = await live('POST', '/v1/live/kiosk/events', { events: [forged], instanceId: INSTANCE.instanceId });
    assert.equal(r.body.chainBroken.reason, 'payload_mismatch');
    r = await live('POST', '/v1/live/kiosk/events', { events: [rec4], instanceId: INSTANCE.instanceId });
    assert.deepEqual(r.body.rejected, []); // the genuine record still goes through after a rejected forgery
    const ev = (await t.db.query("SELECT type FROM proctoring_events WHERE session_id=$1 AND type LIKE 'kiosk%'", [c.sid])).rows.map((x) => x.type);
    assert.ok(ev.includes('kiosk_process_blocked') && ev.includes('kiosk_log_gap'));

    // exit: not while the exam runs
    r = await live('POST', '/v1/live/kiosk/exit-request', { submitted: true });
    assert.equal(r.body.allowed, false);
    // supervisor pin and permit
    const adm = t.jwt('adm1', 'admin', { amr: ['mfa'] });
    r = await t.api('PUT', '/v1/admin/kiosk/exams/EX1/pin', { token: adm, body: { pin: '482915' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await live('POST', '/v1/live/kiosk/exit-pin', { pin: '000000' });
    assert.equal(r.body.ok, false);
    r = await live('POST', '/v1/live/kiosk/exit-pin', { pin: '482915' });
    assert.equal(r.body.ok, true);
    const ring = new KeyRing(t.ctx.svc.kioskSigning.publicKeys(), { now: () => t.clock.now() });
    assert.equal(ring.open(r.body.token, { type: 'exit' }).sid, c.sid);
  } finally { await t.close(); }
});

test('commands are signed, ordered, acknowledged; blocklist and updates are signed', async () => {
  const t = await boot();
  try {
    const c = await readyWithConsent(t);
    const { hs } = await launch(t, c);
    await t.api('POST', '/v1/kiosk/preflight', { body: { ticket: hs.body.ticket, report: REPORT } });
    const st = await t.api('POST', '/v1/kiosk/start', { body: { ticket: hs.body.ticket, traits: {} } });
    const live = t.live(st.body);
    const sup = t.jwt('sup1', 'supervisor', { amr: ['mfa'] });
    let r = await t.api('POST', `/v1/sessions/${c.sid}/kiosk/command`, { token: sup, body: { cmd: 'warn', params: { text: 'Please face the camera' } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await t.api('POST', `/v1/sessions/${c.sid}/kiosk/command`, { token: sup, body: { cmd: 'format_disk' } });
    assert.equal(r.status, 400);
    r = await t.api('POST', `/v1/sessions/${c.sid}/kiosk/command`, { token: sup, body: { cmd: 'terminate', params: { reason: 'short' } } });
    assert.equal(r.status, 400);
    r = await live('GET', '/v1/live/kiosk/commands?after=0');
    assert.equal(r.body.commands.length, 1);
    const ring = new KeyRing(t.ctx.svc.kioskSigning.publicKeys(), { now: () => t.clock.now() });
    const cmd = ring.open(r.body.commands[0], { type: 'command' });
    assert.equal(cmd.cmd, 'warn'); assert.equal(cmd.seq, 1); assert.equal(cmd.sid, c.sid);
    r = await live('POST', `/v1/live/kiosk/commands/${cmd.id}/ack`, { id: cmd.id, seq: 1, result: { ok: true }, at: t.clock.now() });
    assert.equal(r.status, 200);
    r = await live('GET', '/v1/live/kiosk/commands?after=0');
    assert.equal(r.body.commands.length, 0);

    const adm = t.jwt('adm1', 'admin', { amr: ['mfa'] });
    r = await t.api('POST', '/v1/admin/kiosk/blocklist', { token: adm, body: { entries: [{ id: 'newtool', names: ['sneaky'], severity: 'critical' }] } });
    assert.equal(r.body.version, 1);
    r = await live('GET', '/v1/live/kiosk/blocklist?since=0');
    assert.equal(ring.open(r.body.doc, { type: 'blocklist' }).entries[0].id, 'newtool');
    r = await live('GET', '/v1/live/kiosk/blocklist?since=1');
    assert.equal(r.body.doc, null);

    const rel = { platform: 'windows', arch: 'x64', version: '1.2.0', url: 'https://dl.example.org/k-1.2.0.exe', sha256: 'a'.repeat(64), size: 1000, mandatory: true };
    r = await t.api('POST', '/v1/admin/kiosk/releases', { token: adm, body: rel });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    let m = await t.api('GET', '/v1/kiosk/updates/manifest?platform=windows&arch=x64&version=1.0.0');
    assert.equal(m.body.upToDate, true); // unpublished releases are invisible
    await t.api('POST', `/v1/admin/kiosk/releases/${r.body.id}/publish`, { token: adm });
    m = await t.api('GET', '/v1/kiosk/updates/manifest?platform=windows&arch=x64&version=1.0.0');
    assert.equal(ring.open(m.body, { type: 'update' }).version, '1.2.0');
    m = await t.api('GET', '/v1/kiosk/updates/manifest?platform=windows&arch=x64&version=1.2.0');
    assert.equal(m.body.upToDate, true);
  } finally { await t.close(); }
});

test('relaunch after a crash resumes the same session on the same machine and revokes the old token', async () => {
  const t = await boot();
  try {
    const c = await readyWithConsent(t);
    const first = await launch(t, c);
    await t.api('POST', '/v1/kiosk/preflight', { body: { ticket: first.hs.body.ticket, report: REPORT } });
    const st = await t.api('POST', '/v1/kiosk/start', { body: { ticket: first.hs.body.ticket, traits: {} } });
    assert.equal(st.body.resumed, false);
    const old = t.live(st.body);
    // crash → the watchdog relaunches with the same link
    const hs2 = await t.api('POST', '/v1/kiosk/handshake', { body: { launchToken: token(first.link.url), instance: { ...INSTANCE, instanceId: 'inst-cccccccc' } } });
    assert.equal(hs2.status, 200, JSON.stringify(hs2.body));
    assert.equal(hs2.body.relaunch, true);
    const st2 = await t.api('POST', '/v1/kiosk/start', { body: { ticket: hs2.body.ticket, traits: {} } });
    assert.equal(st2.status, 200, JSON.stringify(st2.body));
    assert.equal(st2.body.resumed, true);
    const stale = await old('POST', '/v1/live/heartbeat', { counter: 1 });
    assert.equal(stale.status, 401);
    const fresh = t.live(st2.body);
    const ok = await fresh('POST', '/v1/live/heartbeat', { counter: 1 });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    // renewal proof
    const ts = t.clock.now();
    const { createHmac } = await import('node:crypto');
    const mac = createHmac('sha256', st2.body.renewSecret).update(`renew|${c.sid}|${ts}`).digest('hex');
    let rn = await t.api('POST', '/v1/kiosk/renew', { body: { sessionId: c.sid, instanceId: 'inst-cccccccc', proof: { ts, mac } } });
    assert.equal(rn.status, 200, JSON.stringify(rn.body));
    rn = await t.api('POST', '/v1/kiosk/renew', { body: { sessionId: c.sid, instanceId: 'inst-cccccccc', proof: { ts, mac: 'f'.repeat(64) } } });
    assert.equal(rn.status, 401);
    // the superseded instance cannot renew
    const mac1 = createHmac('sha256', t.ctx.svc.kioskLaunch.renewSecretFor(c.sid, INSTANCE.instanceId)).update(`renew|${c.sid}|${ts}`).digest('hex');
    rn = await t.api('POST', '/v1/kiosk/renew', { body: { sessionId: c.sid, instanceId: INSTANCE.instanceId, proof: { ts, mac: mac1 } } });
    assert.equal(rn.status, 401);
    assert.equal(rn.body.error.code, 'superseded');
    // report for reviewers
    const sup = t.jwt('sup1', 'supervisor', { amr: ['mfa'] });
    const rep = await t.api('GET', `/v1/sessions/${c.sid}/kiosk/report`, { token: sup });
    assert.equal(rep.status, 200, JSON.stringify(rep.body));
    assert.equal(rep.body.relaunches, 1);
  } finally { await t.close(); }
});
