import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';

test('candidate lifecycle: enter → consent → preflight → start → heartbeat → answer → submit (PRO-SES-001..005,012, PRO-INT-002,003,010, PRO-QA-002)', async (x) => {
  const t = await boot(); x.after(t.close);
  await seedExam(t);
  const c = await startCandidate(t);
  assert.equal(c.start.state, 'active');
  assert.ok(c.start.remainingMs > 3500e3 && c.start.remainingMs <= 3600e3);
  let r = await c.live('POST', '/v1/live/heartbeat', { clientTime: t.clock.now() });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await c.live('PUT', '/v1/live/answers', { questionRef: 'q1', value: 'A', revision: 1 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await c.live('POST', '/v1/live/submit', {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const s = (await t.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0];
  assert.equal(s.state, 'closed');
  const sub = (await t.db.query('SELECT * FROM proctoring_submissions WHERE session_id=$1', [c.sid])).rows;
  assert.equal(sub.length, 1);
  // answers are immutable once submitted (database-level on PostgreSQL; service-level here)
  r = await c.live('PUT', '/v1/live/answers', { questionRef: 'q1', value: 'B', revision: 2 });
  assert.notEqual(r.status, 200);
});
