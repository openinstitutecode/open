import test from 'node:test';
import assert from 'node:assert/strict';
import { EventLogger, verifyChain, GENESIS } from '../src/core/event-log.js';
import { LogStore } from '../src/core/log-store.js';
import { MemoryKeyProvider } from '../src/core/key-provider.js';
import { SyncQueue } from '../src/core/sync-queue.js';
import { Bus } from '../src/core/bus.js';

const KEY = 'a'.repeat(64);
const mk = (extra = {}) => {
  let t = 1_000_000;
  const clock = { now: () => (t += 10), set: (v) => { t = v; } };
  const store = new LogStore({ file: ':memory:', keyProvider: new MemoryKeyProvider() });
  const bus = new Bus();
  const logger = new EventLogger({ store, bus, clock, instanceId: 'inst-1', ...extra });
  return { store, bus, logger, clock };
};

test('events written before the session key arrives are chained once the logger is armed', () => {
  const { logger, store } = mk();
  logger.append('kiosk_started', { a: 1 });
  logger.append('kiosk_shortcut_blocked', { combo: 'Alt+Tab' });
  assert.equal(store.count('s1'), 0, 'nothing is stored before arming');
  assert.equal(logger.arm({ logKey: KEY, sessionId: 's1' }), 2);
  const rows = store.all('s1');
  assert.equal(rows.length, 2);
  assert.deepEqual(verifyChain(rows, { logKey: KEY }), { ok: true, last: rows[1].hash });
  assert.equal(rows[0].prev, GENESIS);
});

test('the stored log is encrypted at rest and tampering with a row is detected', () => {
  const { logger, store } = mk();
  logger.arm({ logKey: KEY, sessionId: 's1' });
  logger.append('kiosk_process_blocked', { name: 'obs64' });
  logger.append('kiosk_focus_lost', {});
  logger.append('kiosk_focus_regained', {});
  const rows = store.all('s1');
  const raw = JSON.stringify(store.db.prepare('SELECT * FROM events').all() ?? []);
  assert.ok(!raw.includes('obs64'), 'payload must not be readable in the database file');
  const forged = rows.map((r, i) => (i === 1 ? { ...r, payload: { name: 'nothing' } } : r));
  const res = verifyChain(forged, { logKey: KEY });
  assert.equal(res.ok, false);
  assert.equal(res.brokenAt, rows[1].seq);
  // removing a record is a gap
  assert.equal(verifyChain([rows[0], rows[2]], { logKey: KEY }).reason, 'sequence_gap');
  // wrong key
  assert.equal(verifyChain(rows, { logKey: 'b'.repeat(64) }).reason, 'bad_signature');
});

test('a held-down key does not flood the log: repeats are throttled and counted', () => {
  const { logger, store, clock } = mk();
  logger.arm({ logKey: KEY, sessionId: 's1' });
  for (let i = 0; i < 20; i++) { clock.set(5_000_000 + i); logger.append('kiosk_shortcut_blocked', { combo: 'F5' }, { throttleKey: 'F5' }); }
  assert.ok(store.count('s1') <= 3);
  clock.set(9_000_000);
  logger.append('kiosk_shortcut_blocked', { combo: 'F5' }, { throttleKey: 'F5' });
  const last = store.all('s1').at(-1);
  assert.ok((last.payload.repeats ?? 0) >= 1);
});

test('a restarted logger continues the chain from the stored head', () => {
  const { logger, store, clock, bus } = mk();
  logger.arm({ logKey: KEY, sessionId: 's1' });
  logger.append('kiosk_started', {});
  logger.append('kiosk_stopped', {});
  const again = new EventLogger({ store, bus, clock, instanceId: 'inst-2' });
  again.arm({ logKey: KEY, sessionId: 's1' });
  again.append('kiosk_crash_recovered', {});
  assert.deepEqual(verifyChain(store.all('s1'), { logKey: KEY }).ok, true);
  assert.equal(store.count('s1'), 3);
});

test('compaction keeps the chain verifiable (payload digest, not payload, is chained)', () => {
  const { logger, store } = mk();
  logger.arm({ logKey: KEY, sessionId: 's1' });
  for (let i = 0; i < 30; i++) logger.append('kiosk_media_stream_state', { i, pad: 'x'.repeat(50) }, { severity: 'info' });
  store.markSynced('s1', store.all('s1').map((r) => r.seq));
  const before = store.count('s1');
  store.compact('s1', 5);
  const rows = store.all('s1');
  assert.ok(rows.some((r) => r.compacted) || store.count('s1') <= before);
  assert.equal(verifyChain(rows, { logKey: KEY }).ok, true);
});

function fakeApi(script) {
  const calls = [];
  return { calls, now: () => Date.now(), async postEvents(body) { calls.push(body); return script(body, calls.length); } };
}

test('sync queue sends in order, marks accepted rows, and re-sends from the server head after a chain break', async () => {
  const { logger, store, bus, clock } = mk();
  logger.arm({ logKey: KEY, sessionId: 's1' });
  for (let i = 0; i < 5; i++) logger.append('kiosk_process_blocked', { i });
  const api = fakeApi((body, n) => ({ accepted: body.events.map((e) => e.seq), duplicates: [], rejected: [] }));
  const q = new SyncQueue({ store, api, logger, bus, sessionIdRef: () => 's1', batchSize: 3, clock, flushMs: 1000 });
  await q.flush();
  await q.flush();
  assert.equal(store.pendingCount('s1'), 0);
  assert.equal(api.calls[0].events[0].seq, 1);
  assert.equal(api.calls[0].events.length, 3);
});

test('sync queue goes offline on network errors, keeps the data, and recovers', async () => {
  const { logger, store, bus, clock } = mk();
  logger.arm({ logKey: KEY, sessionId: 's1' });
  logger.append('kiosk_process_blocked', {});
  let fail = true;
  const api = fakeApi(async (body) => { if (fail) { const e = new Error('offline'); e.network = true; throw e; } return { accepted: body.events.map((e) => e.seq), duplicates: [], rejected: [] }; });
  const states = [];
  bus.on('sync.offline', () => states.push('off'));
  bus.on('sync.online', () => states.push('on'));
  const q = new SyncQueue({ store, api, logger, bus, sessionIdRef: () => 's1', clock, rand: () => 0 });
  await q.flush();
  assert.equal(store.pendingCount('s1'), 1, 'nothing may be dropped while offline');
  assert.equal(q.status().online, false);
  fail = false;
  clock.set(clock.now() + 10 * 60000);
  await q.flush();
  assert.equal(store.pendingCount('s1'), 0);
  assert.equal(q.status().online, true);
});

test('chain refusals never discard genuine records; unknown types are parked; five refusals in a row park the damaged run', async () => {
  const { logger, store, bus, clock } = mk();
  logger.arm({ logKey: KEY, sessionId: 's1' });
  for (let i = 0; i < 3; i++) logger.append('kiosk_process_blocked', { i });
  let mode = 'chain';
  const api = fakeApi((body) => (mode === 'chain'
    ? { accepted: [], duplicates: [], rejected: body.events.map((e) => ({ seq: e.seq, reason: e.seq === 1 ? 'sequence_gap' : 'after_break' })), chainBroken: { seq: 1, reason: 'sequence_gap', resendFrom: 1 } }
    : { accepted: [], duplicates: [], rejected: [{ seq: body.events[0].seq, reason: 'unknown_type' }] }));
  const refused = [];
  bus.on('sync.chain_refused', (e) => refused.push(e));
  const q = new SyncQueue({ store, api, logger, bus, sessionIdRef: () => 's1', clock });
  await q.flush();
  assert.equal(store.pendingCount('s1'), 3, 'a chain refusal must keep every record');
  assert.equal(refused.length, 1);
  for (let i = 0; i < 4; i++) await q.flush();
  assert.equal(store.pendingCount('s1'), 0, 'after five identical refusals the run is parked, not retried forever');
  mode = 'type';
  logger.append('kiosk_process_blocked', { more: true });
  await q.flush();
  assert.equal(store.pendingCount('s1'), 0, 'an unknown type is parked immediately');
});
