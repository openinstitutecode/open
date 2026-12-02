import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';

const mfa = { amr: ['mfa'] };
const HOUR = 3600000;

async function world(students = ['S1']) {
  const t = await boot();
  await seedExam(t, { students });
  const c = await startCandidate(t, { student: 'S1' });
  return { t, sid: c.sid || c.sessionId || c.session?.id, who: { admin: t.jwt('adm1', 'admin', mfa), sup: t.jwt('sup1', 'supervisor', mfa), eo: t.jwt('eo1', 'exam_officer', mfa), rev: t.jwt('rev1', 'reviewer', mfa), inv: t.jwt('inv1', 'invigilator', mfa), cand: t.jwt('S1', 'candidate') } };
}

async function openCase(t, sid, { no, hoursAgo, finding = null, status = 'open', closed = false }) {
  const at = new Date(t.ctx.clock.now() - hoursAgo * HOUR).toISOString();
  await t.db.query(
    "INSERT INTO proctoring_incidents (id, institution_id, session_id, case_no, classification, status, opened_by, summary, finding, created_at, updated_at) VALUES ($1,'measur',$2,$3,'integrity_concern',$4,'x','s',$5,$6,$6)",
    [`inc-${no}`, sid, no, closed ? 'closed' : status, finding, at],
  );
}

test('review turnaround: due time is the opening time plus the exam’s tier, and a case is overdue, due soon or on track', async (x) => {
  const { t, sid, who } = await world();
  x.after(t.close);
  await openCase(t, sid, { no: 'C-1', hoursAgo: 80 }); // standard 72 h: overdue
  await openCase(t, sid, { no: 'C-2', hoursAgo: 60 }); // 12 h left of 72: 18 h window for "soon" is 25% = 18 h, so due soon
  await openCase(t, sid, { no: 'C-3', hoursAgo: 10 }); // on track
  await openCase(t, sid, { no: 'C-4', hoursAgo: 5, closed: true }); // closed: not waiting
  await openCase(t, sid, { no: 'C-5', hoursAgo: 5, finding: 'substantiated' }); // decided: not waiting
  const r = await t.api('GET', '/v1/g6/turnaround', { token: who.eo });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const byNo = Object.fromEntries(r.body.cases.map((c) => [c.caseNo, c]));
  assert.deepEqual(Object.keys(byNo).sort(), ['C-1', 'C-2', 'C-3']);
  assert.equal(byNo['C-1'].state, 'overdue');
  assert.equal(byNo['C-2'].state, 'due_soon');
  assert.equal(byNo['C-3'].state, 'on_track');
  assert.ok(byNo['C-1'].minutesLeft < 0 && byNo['C-3'].minutesLeft > 0);
  assert.equal(r.body.totals.waiting, 3);
  assert.equal(r.body.totals.overdue, 1);
  assert.deepEqual(r.body.cases.map((c) => c.caseNo), ['C-1', 'C-2', 'C-3'], 'most urgent first');
  assert.deepEqual(r.body.tiers.map((tr) => [tr.id, tr.hours]), [['urgent', 3], ['priority', 12], ['standard', 72]]);
});

test('review turnaround: choosing a faster tier changes what is overdue, needs a reason, and is kept in history and the audit log', async (x) => {
  const { t, sid, who } = await world();
  x.after(t.close);
  await openCase(t, sid, { no: 'C-1', hoursAgo: 5 }); // fine at 72 h; overdue at urgent (3 h)
  const put = (body, token = who.eo) => t.api('PUT', '/v1/g6/turnaround/exams/EX1/tier', { token, body });
  assert.equal((await put({ tier: 'urgent', reason: 'short' })).status, 400, 'a reason of at least 10 characters is required');
  assert.equal((await put({ tier: 'blazing', reason: 'Results needed the same day' })).status, 400);
  assert.equal((await t.api('PUT', '/v1/g6/turnaround/exams/NOPE/tier', { token: who.eo, body: { tier: 'urgent', reason: 'Results needed the same day' } })).status, 404);
  const ok = await put({ tier: 'urgent', reason: 'Licensing exam, results needed same day' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.hours, 3);
  const board = await t.api('GET', '/v1/g6/turnaround', { token: who.eo });
  assert.equal(board.body.cases[0].state, 'overdue');
  assert.equal(board.body.exams.find((e) => e.examId === 'EX1').tier, 'urgent');
  assert.equal(board.body.exams.find((e) => e.examId === 'EX1').tierIsDefault, false);
  await put({ tier: 'priority', reason: 'Relaxed after the licensing body agreed' });
  const h = await t.api('GET', '/v1/g6/turnaround/exams/EX1/history', { token: who.eo });
  assert.deepEqual(h.body.history.map((x2) => x2.tier), ['priority', 'urgent'], 'newest first');
  assert.equal(h.body.history[1].setBy, 'eo1');
  const log = (await t.db.query("SELECT action FROM proctoring_audit_logs WHERE action='turnaround.tier_set'")).rows;
  assert.equal(log.length, 2);
});

test('review turnaround: on-time share counts decisions made within the tier over the last 30 days', async (x) => {
  const { t, sid, who } = await world();
  x.after(t.close);
  const now = t.ctx.clock.now();
  const insert = (no, createdHoursAgo, decidedHoursAgo) =>
    t.db.query("INSERT INTO proctoring_incidents (id, institution_id, session_id, case_no, classification, status, opened_by, summary, finding, created_at, updated_at) VALUES ($1,'measur',$2,$3,'integrity_concern','closed','x','s','substantiated',$4,$5)", [`d-${no}`, sid, no, new Date(now - createdHoursAgo * HOUR).toISOString(), new Date(now - decidedHoursAgo * HOUR).toISOString()]);
  await insert('D-1', 100, 90); // decided after 10 h: on time at 72 h
  await insert('D-2', 200, 100); // decided after 100 h: late
  await insert('D-3', 50, 40); // 10 h: on time
  const r = await t.api('GET', '/v1/g6/turnaround', { token: who.eo });
  const e = r.body.exams.find((y) => y.examId === 'EX1');
  assert.equal(e.decided30d, 3);
  assert.equal(e.onTimePercent, 67);
});

test('staffing plan: needed invigilators follow the ratio, with a spare once three or more are needed', async (x) => {
  const students = Array.from({ length: 60 }, (_, i) => `S${i + 1}`);
  const { t, who } = await world(students);
  x.after(t.close);
  const plan = async () => (await t.api('GET', '/v1/g6/staffing?days=30', { token: who.sup })).body.exams.find((e) => e.examId === 'EX1');
  let e = await plan();
  assert.equal(e.expected, 60);
  assert.equal(e.ratio, 25);
  assert.equal(e.ratioIsDefault, true);
  assert.equal(e.needed, 4, '60 / 25 rounds up to 3, plus one spare');
  assert.equal(e.spareRecommended, true);
  assert.equal(e.state, 'no_staff');
  assert.equal(e.shortfall, 4);
  const add = (person, token = who.sup) => t.api('POST', '/v1/g6/staffing/exams/EX1/staff', { token, body: { person } });
  assert.equal((await add('Wanjiru Kamau')).status, 200);
  assert.equal((await add('Wanjiru Kamau')).status, 409, 'the same person cannot be rostered twice');
  assert.equal((await add('Ab')).status, 400, 'a name needs at least 3 characters');
  await add('Otieno Odhiambo');
  e = await plan();
  assert.equal(e.onHand, 2);
  assert.equal(e.shortfall, 2);
  assert.equal(e.state, 'short');
  assert.equal(e.actualRatio, 30);
  await add('Achieng Wekesa');
  await add('Kiprop Rono');
  e = await plan();
  assert.equal(e.state, 'covered');
  assert.equal(e.shortfall, 0);
  // a looser ratio needs fewer people
  const set = await t.api('PUT', '/v1/g6/staffing/exams/EX1/target', { token: who.sup, body: { candidatesPerInvigilator: 60 } });
  assert.equal(set.status, 200);
  e = await plan();
  assert.equal(e.needed, 1);
  assert.equal(e.ratioIsDefault, false);
  assert.equal((await t.api('PUT', '/v1/g6/staffing/exams/EX1/target', { token: who.sup, body: { candidatesPerInvigilator: 3 } })).status, 400, 'below 5 is refused');
  assert.equal((await t.api('PUT', '/v1/g6/staffing/exams/EX1/target', { token: who.sup, body: { candidatesPerInvigilator: 101 } })).status, 400);
  // removing someone
  assert.equal((await t.api('DELETE', '/v1/g6/staffing/exams/EX1/staff?person=Kiprop%20Rono', { token: who.sup })).status, 200);
  assert.equal((await t.api('DELETE', '/v1/g6/staffing/exams/EX1/staff?person=Kiprop%20Rono', { token: who.sup })).status, 404);
  assert.equal((await plan()).onHand, 3);
});

test('staffing plan: invigilators already assigned to live sessions count as staff, and an overloaded one is flagged', async (x) => {
  const { t, sid, who } = await world(['S1']);
  x.after(t.close);
  await t.db.query("INSERT INTO invigilator_assignments (id, exam_id, session_id, invigilator, assigned_by, assigned_at) VALUES ('a1','EX1',$1,'inv1','sup1',$2)", [sid, new Date(t.ctx.clock.now()).toISOString()]);
  const e = (await t.api('GET', '/v1/g6/staffing?days=30', { token: who.eo })).body.exams.find((y) => y.examId === 'EX1');
  assert.equal(e.onHand, 1);
  assert.deepEqual(e.assignedLive.map((l) => [l.person, l.sessions, l.overloaded]), [['inv1', 1, false]]);
  assert.equal(e.state, 'covered');
});

test('both features keep to the roles: reviewers see turnaround but cannot change it; invigilators and candidates see neither', async (x) => {
  const { t, who } = await world();
  x.after(t.close);
  const call = (m, p, token, body) => t.api(m, p, { token, body });
  const tier = { tier: 'urgent', reason: 'Results needed the same day' };
  assert.equal((await call('GET', '/v1/g6/turnaround', who.rev)).status, 200);
  assert.equal((await call('PUT', '/v1/g6/turnaround/exams/EX1/tier', who.rev, tier)).status, 403);
  assert.equal((await call('PUT', '/v1/g6/turnaround/exams/EX1/tier', who.sup, tier)).status, 403, 'a supervisor reads but does not set tiers');
  assert.equal((await call('PUT', '/v1/g6/turnaround/exams/EX1/tier', who.eo, tier)).status, 200);
  for (const role of ['inv', 'cand']) {
    assert.equal((await call('GET', '/v1/g6/turnaround', who[role])).status, 403, `${role} turnaround`);
    assert.equal((await call('GET', '/v1/g6/staffing', who[role])).status, 403, `${role} staffing`);
  }
  assert.equal((await call('GET', '/v1/g6/staffing', who.eo)).status, 200);
  assert.equal((await call('POST', '/v1/g6/staffing/exams/EX1/staff', who.eo, { person: 'Someone Else' })).status, 403, 'an exam officer reads staffing but does not roster');
  assert.equal((await call('GET', '/v1/g6/staffing?days=0', who.sup)).status, 400);
  assert.equal((await call('GET', '/v1/g6/staffing?days=90', who.sup)).status, 400);
});

test('migration 015 creates and removes its four tables, with no ";" inside a comment', async () => {
  const fs = await import('node:fs');
  const up = fs.readFileSync('migrations/015_g6_turnaround_staffing.sql', 'utf8');
  const down = fs.readFileSync('migrations/015_g6_turnaround_staffing.down.sql', 'utf8');
  const tables = [...up.matchAll(/CREATE TABLE (\w+)/g)].map((m) => m[1]);
  assert.deepEqual(tables.sort(), ['g6_exam_staff', 'g6_review_tier_history', 'g6_review_tiers', 'g6_staffing_targets']);
  assert.deepEqual([...down.matchAll(/DROP TABLE IF EXISTS (\w+)/g)].map((m) => m[1]).sort(), tables);
  for (const sql of [up, down]) assert.equal(sql.split('\n').filter((l) => l.startsWith('--')).some((l) => l.includes(';')), false);
});
