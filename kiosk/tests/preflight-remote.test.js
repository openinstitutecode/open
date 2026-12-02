import test from 'node:test';
import assert from 'node:assert/strict';
import { PreflightEngine } from '../src/core/preflight.js';
import { RemoteControl } from '../src/core/remote-control.js';
import { Blocklist } from '../src/core/blocklist.js';
import { KeyRing, generateSigningKeyPair, signEd25519 } from '../src/core/crypto.js';
import { canonical } from '../src/core/util.js';
import { buildPolicy } from '../src/core/policy.js';
import { Bus } from '../src/core/bus.js';

function pf(over = {}, serverPolicy = {}) {
  const { policy } = buildPolicy(serverPolicy);
  const logs = [];
  const deps = {
    policy, info: { id: 'windows', release: '10.0.22631' }, blocklist: new Blocklist(), displayCount: () => 1,
    listProcesses: async () => [{ pid: 1, name: 'chrome.exe' }], measureBandwidth: async () => ({ ok: true, kbps: 5000, rttMs: 40 }),
    probeMedia: async () => ({ ok: true, video: { label: 'Cam' }, audio: { label: 'Mic' } }), listUsb: async () => [], isAdmin: async () => false,
    ...over,
  };
  const eng = new PreflightEngine({ deps, bus: new Bus(), logger: { append: (t, p) => logs.push([t, p]) } });
  return { eng, logs, deps };
}
const ONLY = ['os', 'privileges', 'displays', 'processes', 'bandwidth', 'media', 'usb'];

test('preflight: a clean machine can start and the report carries no process names', async () => {
  const f = pf();
  const r = await f.eng.run({ only: ONLY });
  assert.equal(r.canStart, true);
  assert.deepEqual(r.blocking, []);
  const rep = f.eng.report();
  assert.equal(rep.canStart, true);
  assert.ok(!JSON.stringify(rep).includes('chrome'));
});

test('preflight: prohibited program, extra monitor, slow link and old OS each block with a plain fix', async () => {
  const f = pf({ listProcesses: async () => [{ pid: 9, name: 'TeamViewer.exe' }], displayCount: () => 2, measureBandwidth: async () => ({ ok: true, kbps: 10, rttMs: 900 }), info: { id: 'windows', release: '6.1.7601' } });
  const r = await f.eng.run({ only: ONLY });
  assert.equal(r.canStart, false);
  for (const id of ['processes', 'displays', 'bandwidth']) assert.ok(r.blocking.includes(id), `${id} should block: ${JSON.stringify(r.blocking)}`);
  assert.match(r.checks.find((c) => c.id === 'processes').detail, /TeamViewer/);
  assert.ok(r.checks.every((c) => c.status === 'pass' || c.fix));
});

test('preflight: a throwing check fails closed when blocking and warns otherwise; re-running a subset merges results', async () => {
  const f = pf({ measureBandwidth: async () => { throw new Error('boom'); }, isAdmin: async () => { throw new Error('nope'); } });
  const r = await f.eng.run({ only: ONLY });
  assert.equal(r.checks.find((c) => c.id === 'bandwidth').status, 'fail');
  assert.equal(r.checks.find((c) => c.id === 'privileges').status, 'warn');
  assert.equal(r.canStart, false);
  f.deps.measureBandwidth = async () => ({ ok: true, kbps: 9999, rttMs: 10 });
  const again = await f.eng.run({ only: ['bandwidth'] });
  assert.equal(again.canStart, true, 'only the re-run check changed');
  assert.equal(again.checks.length, r.checks.length);
});

test('preflight: storage USB blocks only when the policy says so', async () => {
  const stick = async () => [{ class: 'DiskDrive', name: 'SanDisk USB Flash Drive' }];
  const lax = await pf({ listUsb: stick }).eng.run({ only: ['usb'] });
  assert.equal(lax.canStart, true);
  const strict = await pf({ listUsb: stick }, { lockdown: { kiosk: { usb: { storage: 'block_launch' } } } }).eng.run({ only: ['usb'] });
  assert.equal(strict.canStart, false);
});

function rcFixture(over = {}) {
  const { privateKey, publicRaw } = generateSigningKeyPair();
  const keyRing = new KeyRing([{ kid: 'k1', publicKey: publicRaw }]);
  const doc = (p) => { const payload = { typ: 'command', sid: 's1', exp: Date.now() + 60000, ...p }; return { payload, kid: 'k1', sig: signEd25519(privateKey, canonical(payload)) }; };
  const logs = [];
  const acks = [];
  const api = { base: 'https://x.test', counter: 0, now: () => 1, commands: async () => ({ commands: over.queue || [] }), ackCommand: async (id, a) => acks.push([id, a]) };
  const { policy } = buildPolicy({});
  const rc = new RemoteControl({ api, keyRing, bus: new Bus(), logger: { append: (t, p) => logs.push([t, p]) }, sessionIdRef: () => 's1', session: () => ({ token: 't', signingKey: 'k' }), policy });
  return { rc, doc, logs, acks, api };
}

test('remote control: executes a signed command once, acks it, tracks pause/lock state', async () => {
  const f = rcFixture();
  const seen = [];
  f.rc.handle('warn', async (params) => { seen.push(params.text); return { shown: true }; }).handle('pause', async () => ({}));
  const ack = await f.rc.execute(f.doc({ id: 'c1', seq: 1, cmd: 'warn', params: { text: 'Eyes on screen' } }), 'poll');
  assert.equal(ack.result.ok, true);
  assert.deepEqual(seen, ['Eyes on screen']);
  assert.equal(f.acks.length, 1);
  await f.rc.execute(f.doc({ id: 'c2', seq: 2, cmd: 'pause' }), 'poll');
  assert.equal(f.rc.state.paused, true);
});

test('remote control: replays, out-of-order, wrong session, unknown command, forged and expired documents are all refused', async () => {
  const f = rcFixture();
  f.rc.handle('ping', async () => ({}));
  const ok = f.doc({ id: 'a', seq: 5, cmd: 'ping' });
  assert.equal((await f.rc.execute(ok, 'ws')).result.ok, true);
  assert.equal((await f.rc.execute(ok, 'ws')).reason, 'replayed');
  assert.equal((await f.rc.execute(f.doc({ id: 'b', seq: 4, cmd: 'ping' }), 'ws')).reason, 'replayed', 'older sequence');
  assert.equal((await f.rc.execute(f.doc({ id: 'c', seq: 6, cmd: 'ping', sid: 'other' }), 'ws')).reason, 'wrong_session');
  assert.equal((await f.rc.execute(f.doc({ id: 'd', seq: 7, cmd: 'format_disk' }), 'ws')).reason, 'unknown_command');
  const forged = f.doc({ id: 'e', seq: 8, cmd: 'ping' });
  forged.payload.cmd = 'terminate';
  assert.equal((await f.rc.execute(forged, 'ws')).reason, 'unverified');
  assert.equal((await f.rc.execute(f.doc({ id: 'f', seq: 9, cmd: 'ping', exp: Date.now() - 1 }), 'ws')).reason, 'unverified');
  assert.equal((await f.rc.execute({ payload: { x: 1 } }, 'ws')).reason, 'unverified');
});

test('remote control: a command with no handler is acknowledged as failed, a throwing handler never crashes the kiosk, poll drains the queue', async () => {
  const f = rcFixture();
  assert.equal((await f.rc.execute(f.doc({ id: 'n', seq: 1, cmd: 'lock' }), 'poll')).result.reason, 'no_handler');
  f.rc.handle('message', async () => { throw new Error('ui gone'); });
  assert.equal((await f.rc.execute(f.doc({ id: 'm', seq: 2, cmd: 'message' }), 'poll')).result.ok, false);
  const q = rcFixture({ queue: [] });
  q.api.commands = async (after) => ({ commands: [q.doc({ id: 'p1', seq: after + 1, cmd: 'ping' }), q.doc({ id: 'p2', seq: after + 2, cmd: 'ping' })] });
  q.rc.handle('ping', async () => ({}));
  assert.equal(await q.rc.poll(), 2);
  assert.equal(q.rc.lastSeq, 2);
});
