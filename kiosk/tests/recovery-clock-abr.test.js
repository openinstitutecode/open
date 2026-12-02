import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RecoveryJournal, RecoveryManager } from '../src/core/crash-recovery.js';
import { buildNtpRequest, parseNtpResponse, measureClock, ClockGuard } from '../src/core/ntp-check.js';
import { AbrController, sampleFromStats, senderParams, TIERS } from '../src/core/abr.js';
import { buildPolicy } from '../src/core/policy.js';
import { Bus } from '../src/core/bus.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kiosk-rec-'));

test('journal: entries survive a "crash", are undone in reverse order exactly once, and only successful undos are cleared', async () => {
  const dir = tmp();
  const j1 = new RecoveryJournal(path.join(dir, 'j.json'));
  j1.record('taskbar', { op: 'taskbar', visible: true }, 'a');
  j1.record('keyboard', { op: 'keyboard' }, 'b');
  j1.record('stubborn', { op: 'nope' }, 'c');
  // A fresh object over the same file stands in for the next process.
  const j2 = new RecoveryJournal(path.join(dir, 'j.json'));
  const order = [];
  const restorer = { apply: async (e) => { order.push(e.note); return e.note !== 'c'; } };
  const mgr = new RecoveryManager({ journal: j2, restorer, lockFile: path.join(dir, 'run.lock') });
  const r = await mgr.recover();
  assert.equal(r.crashed, true);
  assert.deepEqual(order, ['c', 'b', 'a']);
  assert.deepEqual(r.restored.map((x) => x.note), ['b', 'a']);
  assert.deepEqual(r.failed.map((x) => x.note), ['c']);
  assert.equal(j2.pending.length, 1, 'the failed undo stays queued for the watchdog to retry');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a stale run marker with a dead pid is a crash; a live pid or a clean exit is not', async () => {
  const dir = tmp();
  const lock = path.join(dir, 'run.lock');
  const mk = () => new RecoveryManager({ journal: new RecoveryJournal(path.join(dir, 'j.json')), restorer: { apply: async () => true }, lockFile: lock });
  fs.writeFileSync(lock, JSON.stringify({ pid: 2 ** 22 + 12345, at: 1 }));
  assert.equal((await mk().recover()).crashed, true);
  assert.equal(fs.existsSync(lock), false, 'lock released after recovery');
  fs.writeFileSync(lock, JSON.stringify({ pid: process.ppid || 1, at: 1 }));
  assert.equal((await mk().recover()).crashed, false);
  const m = mk();
  m.markRunning();
  m.markClean();
  assert.equal(fs.existsSync(lock), false);
  assert.equal((await mk().recover()).crashed, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('NTP: request layout, offset/delay arithmetic, and refusal of kiss-of-death and unsynchronised replies', () => {
  const req = buildNtpRequest(Date.UTC(2026, 10, 18));
  assert.equal(req.length, 48);
  assert.equal(req[0], 0x23);
  const reply = (offsetMs, { stratum = 2, li = 0, t0 = 1_000_000 } = {}) => {
    const b = Buffer.alloc(48);
    b[0] = (li << 6) | (4 << 3) | 4; b[1] = stratum;
    const put = (o, ms) => { const t = ms + 2208988800000; b.writeUInt32BE(Math.floor(t / 1000), o); b.writeUInt32BE(Math.floor(((t % 1000) / 1000) * 2 ** 32), o + 4); };
    put(32, t0 + 50 + offsetMs); put(40, t0 + 51 + offsetMs);
    return b;
  };
  const r = parseNtpResponse(reply(5000), 1_000_000, 1_000_101);
  assert.ok(Math.abs(r.offsetMs - 5000) < 5, `offset ${r.offsetMs}`);
  assert.ok(Math.abs(r.delayMs - 100) < 5, `delay ${r.delayMs}`);
  assert.throws(() => parseNtpResponse(reply(0, { stratum: 0 }), 0, 1), /kiss/);
  assert.throws(() => parseNtpResponse(reply(0, { li: 3 }), 0, 1), /synchronised/);
  assert.throws(() => parseNtpResponse(Buffer.alloc(10), 0, 1), /short/);
});

test('measureClock: picks the lowest-delay sample, falls back to HTTP, reports no_reference when all fail', async () => {
  const q = async (s) => { if (s === 'bad') throw new Error('timeout'); return { offsetMs: s === 'a' ? 100 : 400, delayMs: s === 'a' ? 20 : 80, source: 'ntp', server: s }; };
  const r = await measureClock({ servers: ['a', 'b', 'bad'], query: q });
  assert.equal(r.server, 'a');
  assert.equal(r.samples, 2);
  assert.equal(r.spreadMs, 300);
  const f = await measureClock({ servers: ['bad'], httpFallback: ['u'], query: q, http: async () => ({ offsetMs: 7, delayMs: 300, source: 'http', server: 'u' }) });
  assert.equal(f.source, 'http');
  const n = await measureClock({ servers: ['bad'], query: q, http: async () => { throw new Error('x'); } });
  assert.deepEqual([n.ok, n.reason], [false, 'no_reference']);
});

test('ClockGuard: wall-clock jump, time-zone change and network skew are each logged once and emitted', async () => {
  const { policy } = buildPolicy({});
  const logs = [];
  const bus = new Bus();
  const seen = [];
  bus.on('clock.violation', (e) => seen.push(e.kind));
  let wall = 1_000_000, mono = 5_000, zone = { zone: 'Africa/Nairobi', offsetMin: 180 }, offset = 0;
  const g = new ClockGuard({ policy, bus, logger: { append: (t, p) => logs.push([t, p]) }, wall: () => wall, mono: () => mono, zone: () => zone, measure: async () => ({ ok: true, offsetMs: offset, delayMs: 10, source: 'ntp', server: 's' }) });
  await g.start();
  g.stop();
  wall += 1000; mono += 1000; g.tick();
  assert.deepEqual(seen, [], 'normal passage of time is silent');
  wall += 3_600_000 + 1000; mono += 1000; g.tick();
  assert.deepEqual(seen, ['clock_jump']);
  zone = { zone: 'Europe/London', offsetMin: 0 }; g.tick();
  assert.deepEqual(seen, ['clock_jump', 'timezone_changed']);
  offset = policy.clock.maxSkewMs + 60_000; await g.check();
  assert.equal(seen.at(-1), 'clock_skew');
  assert.ok(logs.every(([t]) => t === 'kiosk_clock_skew'));
});

test('ABR: drops fast on loss, climbs slowly, never leaves audio_only without a server clamp, big loss skips a tier', () => {
  const bad = { lossPct: 8, rttMs: 200, availableKbps: null };
  const good = { lossPct: 0, rttMs: 40, availableKbps: 9000 };
  const a = new AbrController();
  assert.equal(a.update(bad), null);
  assert.equal(a.update(bad).name, 'medium');
  for (let i = 0; i < 5; i++) assert.equal(a.update(good), null);
  assert.equal(a.update(good).name, 'high');
  const b = new AbrController();
  b.update({ ...bad, lossPct: 30 });
  assert.equal(b.update({ ...bad, lossPct: 30 }).name, 'low');
  const c = new AbrController({ startTier: TIERS.length - 1 });
  c.update(bad); assert.equal(c.update(bad), null);
  const d = new AbrController();
  d.clamp('low');
  assert.equal(d.current.name, 'low');
  for (let i = 0; i < 20; i++) d.update(good);
  assert.equal(d.current.name, 'low', 'a server clamp is a floor on quality');
});

test('ABR: stats deltas become kbps and loss%; audio_only turns video and screen off', () => {
  const s = sampleFromStats({ bytesSent: 0, packetsSent: 0, packetsLost: 0, ts: 0 }, { bytesSent: 125000, packetsSent: 90, packetsLost: 10, ts: 2000, rttMs: 80 });
  assert.equal(Math.round(s.kbps), 500);
  assert.equal(Math.round(s.lossPct), 10);
  assert.equal(sampleFromStats(null, { ts: 1 }).kbps, null);
  const t = TIERS.at(-1);
  assert.deepEqual(senderParams(t, 'video'), { active: false });
  assert.equal(senderParams(t, 'audio').active, true);
});
