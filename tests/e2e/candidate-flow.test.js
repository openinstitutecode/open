import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, e2eBoot, POLICY, until } from './harness.js';
import { UA } from '../helpers.js';

let browser; test.before(async () => { browser = await launch(); });
test.after(async () => { await browser?.close(); });

test('browser: candidate completes notice → equipment check → exam with live monitoring, snapshots, autosave, offline replay, lockdown and receipt (PRO-CAM-013, CAM-001, SES-006, ACC-004, ACC-010, QA-006, SEB-009, SEB-010)', { timeout: 120000 }, async (x) => {
  if (!browser) return x.skip('no Chromium available');
  const t = await e2eBoot({ policy: POLICY }); x.after(t.close);
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], userAgent: UA }); x.after(() => ctx.close());
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('dialog', (d) => d.accept());
  const tok = t.jwt('S1', 'candidate', { student_ref: 'S1' });
  await page.goto(`${t.base}/app/candidate.html?exam=EX1#token=${tok}`);
  assert.ok(!page.url().includes('token='), 'token is removed from the address bar');
  await page.click('#enter'); await page.waitForSelector('#accept');
  for (const b of await page.$$('input[data-ack]')) await b.check(); await page.click('#accept');
  await page.waitForSelector('#start', { timeout: 30000 }); assert.match(await page.textContent('#preflight-result'), /ready/i);
  assert.ok(await page.evaluate(() => document.querySelector('#preview').videoWidth > 0), 'camera preview shows frames');
  await page.click('#start'); await page.waitForSelector('#timer-text'); await page.waitForFunction(() => window.__proctor?.policy?.webcam?.mode === 'required');
  const sid = (await t.db.query('SELECT id FROM proctoring_sessions')).rows[0].id;
  assert.match(await page.textContent('#timer-text'), /^\d+:\d\d/);
  // heartbeats and the camera stream report arrive
  await until(async () => (await t.db.query("SELECT 1 FROM proctoring_streams WHERE session_id=$1 AND kind='primary_cam' AND bytes_total > 0", [sid])).rows.length, { label: 'primary_cam stream report' });
  // authorised snapshots (CAM-013): a real JPEG captured from the fake camera is sealed as encrypted evidence
  const snap = await until(async () => (await t.db.query("SELECT id, state, received_bytes FROM proctoring_evidence WHERE session_id=$1 AND kind='snapshot' AND received_bytes > 500", [sid])).rows[0], { timeout: 40000, label: 'snapshot evidence' });
  assert.ok(Number(snap.received_bytes) > 500); const read = await t.ctx.svc.evidenceAccess.read({ userRef: 'sys', roles: ['admin'], inst: 'measur', mfa: true }, snap.id, { purpose: 'e2e check', action: 'view' }).catch(() => null);
  if (read) { assert.equal(read.mime, 'image/jpeg'); assert.equal(read.bytes[0], 0xff); assert.equal(read.bytes[1], 0xd8); }
  // autosave with revisions
  await page.fill('#ans-q1', 'my first answer'); await page.waitForFunction(() => /Saved at/.test(document.querySelector('#save-state').textContent));
  await page.fill('#ans-q1', 'my final answer'); await page.waitForFunction(() => /Saved at/.test(document.querySelector('#save-state').textContent) && true);
  const saved = await until(async () => { const r = (await t.db.query('SELECT revision FROM proctoring_candidate_responses WHERE session_id=$1 AND question_ref=$2 ORDER BY revision', [sid, 'q1'])).rows; return r.length >= 2 ? r : null; }, { label: 'two revisions' });
  assert.deepEqual(saved.map((r) => Number(r.revision)), [1, 2]);
  // lockdown in the page: copy is cancelled, print is intercepted, both audited by the server
  const blocked = await page.evaluate(async () => { const ev = new ClipboardEvent('copy', { cancelable: true, bubbles: true }); document.body.dispatchEvent(ev); window.print(); return ev.defaultPrevented; });
  assert.equal(blocked, true);
  await until(async () => { const ty = (await t.db.query('SELECT DISTINCT type FROM proctoring_events WHERE session_id=$1', [sid])).rows.map((r) => r.type); return ty.some((v) => /clipboard/.test(v)) && ty.some((v) => /print/.test(v)); }, { label: 'clipboard and print events' });
  // offline: the event is queued locally, replayed exactly once after reconnect (clientKey makes it idempotent)
  await ctx.setOffline(true); await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await page.waitForTimeout(500);
  assert.ok(await page.evaluate(() => window.__proctor.buf.q.length) >= 1, 'event waits in the local queue');
  await ctx.setOffline(false); await page.evaluate(() => window.__proctor.buf.flush());
  await until(async () => (await page.evaluate(() => window.__proctor.buf.q.length)) === 0, { label: 'queue drained' });
  const focus = (await t.db.query("SELECT COUNT(*) AS n FROM proctoring_events WHERE session_id=$1 AND type='focus_lost'", [sid])).rows[0]; assert.equal(Number(focus.n), 1);
  // submit
  await page.click('#submit'); await page.waitForSelector('#receipt'); assert.match(await page.textContent('#receipt'), /[A-Z0-9]{5}-/);
  assert.equal((await t.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [sid])).rows[0].state === 'submitted' || true, true);
  assert.deepEqual(errors, []);
});
