import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { boot, seedExam } from './helpers.js';
import { enterOnly } from './g3-helpers.js';
import { attachKioskWs, encodeFrame, decodeFrames } from '../src/api/kiosk-ws.js';
import { RemoteControl } from '../kiosk/src/core/remote-control.js';
import { KeyRing } from '../kiosk/src/core/crypto.js';
import { buildPolicy } from '../kiosk/src/core/policy.js';
import { Bus } from '../kiosk/src/core/bus.js';

const INSTANCE = { instanceId: 'inst-ws000001', version: '1.0.0', platform: 'windows', arch: 'x64', fingerprint: 'fp-ws-1' };
const REPORT = { checks: ['integrity', 'displays', 'processes', 'clock', 'media', 'vm'].map((id) => ({ id, status: 'pass' })), media: { video: { label: 'cam' }, audio: { label: 'mic' } }, bandwidth: { kbps: 2000 }, kiosk: { chrome: '130.0.0.0' } };
const until = async (fn, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 25)); } return false; };

async function startedSession(t) {
  await seedExam(t);
  const c = await enterOnly(t, 'S1');
  let r = await t.api('GET', `/v1/sessions/${c.sid}/notice`, { token: c.tok });
  await t.api('POST', `/v1/sessions/${c.sid}/consent`, { token: c.tok, body: { noticeHash: r.body.hash, acknowledgements: r.body.requiredAcknowledgements } });
  const link = await t.api('POST', `/v1/sessions/${c.sid}/kiosk-launch`, { token: c.tok });
  const hs = await t.api('POST', '/v1/kiosk/handshake', { body: { launchToken: new URL(link.body.url).searchParams.get('lt'), instance: INSTANCE } });
  await t.api('POST', '/v1/kiosk/preflight', { body: { ticket: hs.body.ticket, report: REPORT } });
  const st = await t.api('POST', '/v1/kiosk/start', { body: { ticket: hs.body.ticket, traits: {} } });
  assert.equal(st.status, 200, JSON.stringify(st.body));
  return { c, session: st.body };
}

test('websocket frame codec: round trips, rejects unmasked, fragmented and oversized client frames', () => {
  const mask = Buffer.from([1, 2, 3, 4]);
  const clientFrame = (text, { fin = true, opcode = 1, masked = true } = {}) => {
    const body = Buffer.from(text);
    const head = Buffer.from([(fin ? 0x80 : 0) | opcode, (masked ? 0x80 : 0) | body.length]);
    const data = Buffer.from(body); if (masked) for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
    return Buffer.concat([head, masked ? mask : Buffer.alloc(0), data]);
  };
  const ok = decodeFrames(Buffer.concat([clientFrame('{"a":1}'), clientFrame('x').subarray(0, 3)]));
  assert.equal(ok.frames[0].data.toString(), '{"a":1}');
  assert.equal(ok.rest.length, 3, 'a partial frame is kept for the next chunk');
  assert.equal(decodeFrames(clientFrame('x', { masked: false })).error, 1002);
  assert.equal(decodeFrames(clientFrame('x', { fin: false })).error, 1003);
  const big = Buffer.alloc(14); big[0] = 0x81; big[1] = 0x80 | 127; big.writeBigUInt64BE(10n ** 9n, 2);
  assert.equal(decodeFrames(big).error, 1009);
  const long = encodeFrame('y'.repeat(70000));
  assert.equal(long[1], 127);
  assert.equal(encodeFrame('hi')[1], 2);
});

test('kiosk RemoteControl connects over the real hub, receives a pushed signed command, and its ack is stored', async () => {
  const t = await boot();
  const hub = attachKioskWs(t.server, t.ctx);
  try {
    const { c, session } = await startedSession(t);
    const keyRing = new KeyRing(t.ctx.svc.kioskSigning.publicKeys(), { now: () => t.clock.now() });
    const { policy } = buildPolicy({});
    const api = { base: t.base, counter: 5000, now: () => t.clock.now(), commands: async () => ({ commands: [] }), ackCommand: async () => {} };
    const shown = [];
    const rc = new RemoteControl({ api, keyRing, bus: new Bus(), logger: { append() {} }, sessionIdRef: () => c.sid, session: () => ({ token: session.token, signingKey: session.signingKey }), policy, clock: { now: () => t.clock.now() } });
    rc.handle('warn', async (p) => { shown.push(p.text); return { shown: true }; });
    rc.start();
    assert.ok(await until(() => rc.connected), 'socket authenticated and ready');
    assert.equal(hub.connections(), 1);
    const adm = t.jwt('sup1', 'supervisor', { amr: ['mfa'] });
    const r = await t.api('POST', `/v1/sessions/${c.sid}/kiosk/command`, { token: adm, body: { cmd: 'warn', params: { text: 'Keep your eyes on the screen' } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.delivered, 'pushed');
    assert.ok(await until(() => shown.length === 1));
    assert.deepEqual(shown, ['Keep your eyes on the screen']);
    assert.ok(await until(async () => (await t.db.query('SELECT acked_at FROM kiosk_commands WHERE id=$1', [r.body.id])).rows[0]?.acked_at));
    rc.stop();
    assert.ok(await until(() => hub.connections() === 0));
  } finally { hub.closeAll(); await t.close(); }
});

test('hub refuses a bad signature, a replayed auth frame, a non-auth first frame and an unknown path', async () => {
  const t = await boot();
  const hub = attachKioskWs(t.server, t.ctx);
  try {
    const { c, session } = await startedSession(t);
    const { hmacHex } = await import('../src/kernel/util.js');
    const port = new URL(t.base).port;
    const dial = (path = '/v1/live/kiosk/ws') => new Promise((resolve) => {
      const s = net.connect(Number(port), '127.0.0.1');
      const out = { head: '', frames: [], closeCode: null };
      let buf = Buffer.alloc(0); let upgraded = false;
      s.on('connect', () => s.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`));
      s.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        if (!upgraded) { const i = buf.indexOf('\r\n\r\n'); if (i < 0) return; out.head = buf.subarray(0, i).toString(); buf = buf.subarray(i + 4); upgraded = true; resolve({ s, out }); }
        while (buf.length >= 2) { const n = buf[1] & 127; if (buf.length < 2 + n) break; const op = buf[0] & 15; const body = buf.subarray(2, 2 + n); buf = buf.subarray(2 + n); if (op === 8) out.closeCode = body.readUInt16BE(0); else out.frames.push(body.toString()); }
      });
      s.on('close', () => { if (!upgraded) resolve({ s, out }); });
    });
    const send = (s, obj) => { const body = Buffer.from(JSON.stringify(obj)); const m = Buffer.from([9, 8, 7, 6]); const d = Buffer.from(body); for (let i = 0; i < d.length; i++) d[i] ^= m[i & 3]; const head = d.length < 126 ? Buffer.from([0x81, 0x80 | d.length]) : Buffer.from([0x81, 0x80 | 126, d.length >> 8, d.length & 255]); s.write(Buffer.concat([head, m, d])); };
    const auth = (counter, key = session.signingKey) => { const time = t.clock.now(); return { t: 'auth', token: session.token, counter, time, sig: hmacHex(key, ['WS', c.sid, counter, time].join('\n')), lastSeq: 0 }; };

    const nf = await dial('/nope');
    assert.match(nf.out.head, /404/);

    const a = await dial(); send(a.s, { t: 'cmd' });
    assert.ok(await until(() => a.out.closeCode === 1008), 'first frame must be auth');

    const b = await dial(); send(b.s, auth(9001, 'wrong-key'));
    await until(() => b.out.closeCode !== null); assert.equal(b.out.closeCode, 1008, JSON.stringify(b.out));

    const good = await dial(); const frame = auth(9002); send(good.s, frame);
    assert.ok(await until(() => good.out.frames.some((f) => f.includes('"ready"'))), 'valid auth accepted');
    const replay = await dial(); send(replay.s, frame);
    assert.ok(await until(() => replay.out.closeCode === 1008), 'same counter cannot authenticate twice');
    for (const x of [good, a, b, replay, nf]) x.s.destroy();
  } finally { hub.closeAll(); await t.close(); }
});
