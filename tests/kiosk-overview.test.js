import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam } from './helpers.js';
import { enterOnly } from './g3-helpers.js';

const INSTANCE = { instanceId: 'inst-ovw00001', version: '1.0.0', platform: 'windows', arch: 'x64', fingerprint: 'fp-ovw-1' };
const staff = (t, id, role) => t.jwt(id, role, { amr: ['pwd', 'mfa'] });

async function ready(t) {
  await seedExam(t, { students: ['S1', 'S2'] });
  const c = await enterOnly(t, 'S1');
  const n = (await t.api('GET', `/v1/sessions/${c.sid}/notice`, { token: c.tok })).body;
  await t.api('POST', `/v1/sessions/${c.sid}/consent`, { token: c.tok, body: { noticeHash: n.hash, acknowledgements: n.requiredAcknowledgements } });
  return c;
}

test('fleet shows who has opened the kiosk; candidate status and downloads work; staff reads are permission-checked', async () => {
  const t = await boot();
  try {
    const c = await ready(t);
    const sup = staff(t, 'sup1', 'supervisor'); const adm = staff(t, 'adm1', 'admin');

    // before the kiosk is opened
    let r = await t.api('GET', `/v1/sessions/${c.sid}/kiosk/status`, { token: c.tok });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.opened, false);
    assert.deepEqual(r.body.downloads, []);
    r = await t.api('GET', '/v1/exams/EX1/kiosk/fleet', { token: sup });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.summary.notOpened, r.body.summary.total);

    // publish a release, open the kiosk
    r = await t.api('POST', '/v1/admin/kiosk/releases', { token: adm, body: { platform: 'windows', arch: 'x64', version: '1.0.0', url: 'https://downloads.example.org/kiosk-1.0.0.exe', sha256: 'a'.repeat(64), size: 1000, mandatory: false } });
    assert.ok(r.status < 300, JSON.stringify(r.body));
    await t.api('POST', `/v1/admin/kiosk/releases/${r.body.id}/publish`, { token: adm });
    r = await t.api('GET', '/v1/kiosk/downloads');
    assert.equal(r.status, 200);
    assert.equal(r.body.downloads.length, 1);
    assert.equal(r.body.downloads[0].platform, 'windows');
    const link = (await t.api('POST', `/v1/sessions/${c.sid}/kiosk-launch`, { token: c.tok })).body;
    const lt = new URL(link.url).searchParams.get('lt');
    r = await t.api('POST', '/v1/kiosk/handshake', { body: { launchToken: lt, instance: INSTANCE } });
    assert.equal(r.status, 200, JSON.stringify(r.body));

    r = await t.api('GET', '/v1/exams/EX1/kiosk/fleet', { token: sup });
    const mine = r.body.sessions.find((s) => s.sessionId === c.sid);
    assert.equal(mine.kiosk, 'running');
    assert.equal(mine.platform, 'windows');
    assert.equal(mine.restarts, 0);
    assert.equal(r.body.summary.running, 1);
    r = await t.api('GET', `/v1/sessions/${c.sid}/kiosk/status`, { token: c.tok });
    assert.equal(r.body.opened, true);

    // another candidate cannot read this session's status
    const other = await enterOnly(t, 'S2');
    r = await t.api('GET', `/v1/sessions/${c.sid}/kiosk/status`, { token: other.tok });
    assert.ok([403, 404].includes(r.status), `status ${r.status}`);

    // admin reads
    r = await t.api('GET', '/v1/admin/kiosk/releases', { token: adm });
    assert.equal(r.status, 200); assert.equal(r.body.releases.length, 1); assert.equal(r.body.releases[0].published, true);
    r = await t.api('GET', '/v1/admin/kiosk/blocklist', { token: adm });
    assert.equal(r.status, 200); assert.ok(Array.isArray(r.body.entries));
    r = await t.api('GET', '/v1/admin/kiosk/exams/EX1/pin', { token: adm });
    assert.equal(r.status, 200); assert.equal(r.body.set, false);
    await t.api('PUT', '/v1/admin/kiosk/exams/EX1/pin', { token: adm, body: { pin: '482913' } });
    r = await t.api('GET', '/v1/admin/kiosk/exams/EX1/pin', { token: adm });
    assert.equal(r.body.set, true);
    assert.ok(!JSON.stringify(r.body).includes('482913') && !('pin_hash' in r.body), 'the PIN or its hash must never be returned');

    // candidates cannot use the staff endpoints
    r = await t.api('GET', '/v1/admin/kiosk/releases', { token: c.tok });
    assert.ok([401, 403].includes(r.status));
    r = await t.api('GET', '/v1/exams/EX1/kiosk/fleet', { token: c.tok });
    assert.ok([401, 403].includes(r.status));
  } finally { await t.close(); }
});
