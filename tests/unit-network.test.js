import test from 'node:test';
import assert from 'node:assert/strict';
import { pj } from '../src/kernel/util.js';
import { boot, seedExam, startCandidate } from './helpers.js';
import { matchEntry } from '../src/services/seb/PRO-SEB-007.url-allowlist.js';
import { normalise } from '../src/services/seb/PRO-SEB-012.prohibited-apps.js';
import { wilson } from '../src/services/ai/PRO-AI-013.model-performance.js';
import { LADDER } from '../src/services/accessibility/PRO-ACC-008.adaptive-quality.js';
import { highRiskFeatures } from '../src/services/privacy/PRO-SEC-016.privacy-impact-assessment.js';
import { BASE_SETTINGS } from '../src/services/core/PRO-CORE-002.profiles.js';
import { getPath, setPath, leafPaths, ms, sha256, stable, clamp } from '../src/kernel/util.js';
import { EVENTS, severityRank } from '../src/kernel/events.js';

test('unit: URL allowlist matching never matches look-alike hosts or other schemes (PRO-QA-001)', () => {
  const u = (s) => new URL(s);
  assert.equal(matchEntry(u('https://a.example.org/x'), '*.example.org'), true);
  assert.equal(matchEntry(u('https://example.org/x'), '*.example.org'), false);
  assert.equal(matchEntry(u('https://evilexample.org/'), '*.example.org'), false);
  assert.equal(matchEntry(u('https://example.org.evil.com/'), 'example.org'), false);
  assert.equal(matchEntry(u('https://docs.example.org/a/b'), 'https://docs.example.org/a/*'), true);
  assert.equal(matchEntry(u('https://docs.example.org/ab'), 'https://docs.example.org/a/*'), false);
  assert.equal(matchEntry(u('http://docs.example.org/a/b'), 'https://docs.example.org/a/*'), false);
});

test('unit: process names, statistics, ladders and helpers behave on edge cases (PRO-QA-001)', () => {
  assert.equal(normalise('C:\\Program Files\\AnyDesk\\AnyDesk.EXE'), 'anydesk');
  assert.equal(normalise('/Applications/zoom.us.app'), 'zoom.us');
  assert.deepEqual(wilson(0, 0), { low: 0, high: 1 });
  const w = wilson(0, 20); assert.ok(w.low === 0 && w.high > 0.1 && w.high < 0.2);
  assert.ok(LADDER.every((r, i) => i === 0 || (r.kbps < LADDER[i - 1].kbps && r.width < LADDER[i - 1].width)), 'ladder strictly descends');
  assert.deepEqual(highRiskFeatures(structuredClone(BASE_SETTINGS)), [], 'baseline needs no privacy impact assessment');
  assert.deepEqual(highRiskFeatures({ ...structuredClone(BASE_SETTINGS), microphone: { mode: 'optional' } }), ['audio']);
  const o = {}; setPath(o, 'a.b.c', 1); assert.equal(getPath(o, 'a.b.c'), 1); assert.equal(getPath(o, 'a.x.c'), undefined);
  assert.deepEqual(leafPaths({ a: { b: 1, c: [1] }, d: {} }), [['a.b', 1], ['a.c', [1]], ['d', {}]]);
  assert.equal(ms(1700000000000), 1700000000000); assert.equal(ms('2026-01-01T00:00:00Z'), 1767225600000); assert.ok(Number.isNaN(ms('garbage')) || ms('garbage') === null);
  assert.equal(sha256(stable({ b: 1, a: 2 })), sha256(stable({ a: 2, b: 1 })), 'stable serialisation ignores key order');
  assert.equal(clamp(5, 1, 3), 3); assert.equal(clamp(-1, 1, 3), 1);
  assert.ok(severityRank('critical') > severityRank('high') && severityRank('info') === 0);
  for (const [k, e] of Object.entries(EVENTS)) assert.ok(['client', 'server'].includes(e.origin) && e.desc, k);
});

test('network interruption: events buffered offline replay once, the timer keeps running and a lost heartbeat is flagged then recovered (PRO-QA-006, SES-007, ACC-010)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t);
  const c = await startCandidate(t);
  const before = (await c.live('GET', '/v1/live/timer')).body.remainingMs;
  const buffered = [0, 1, 2].map((i) => ({ clientKey: `off-${i}`, type: 'focus_lost', clientTs: t.clock.now() - 60000 + i * 1000 }));
  t.clock.advance(120000); // two minutes with no connection
  await t.ctx.svc.heartbeat.sweep();
  let s = (await t.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0].state; assert.equal(s, 'disconnected');
  let r = await c.live('POST', '/v1/live/events', { events: buffered }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.accepted, 3);
  r = await c.live('POST', '/v1/live/events', { events: buffered }); assert.equal(r.body.duplicates, 3); assert.equal(r.body.accepted, 0);
  const ev = (await t.db.query("SELECT payload FROM proctoring_events WHERE session_id=$1 AND type='focus_lost'", [c.sid])).rows;
  assert.equal(ev.length, 3); assert.ok(pj(ev[0].payload).bufferedMs >= 30000, 'buffering delay is kept as context');
  r = await c.live('POST', '/v1/live/heartbeat', { counter: 1 }); assert.equal(r.status, 200, JSON.stringify(r.body));
  s = (await t.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0].state; assert.equal(s, 'active');
  const after = (await c.live('GET', '/v1/live/timer')).body.remainingMs;
  assert.ok(before - after >= 119000, 'the exam clock did not stop while the candidate was offline');
  assert.ok((await t.db.query("SELECT 1 FROM proctoring_events WHERE session_id=$1 AND type IN ('heartbeat_lost','heartbeat_recovered')", [c.sid])).rows.length >= 2);
});
