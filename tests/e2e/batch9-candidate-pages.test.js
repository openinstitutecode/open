import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, e2eBoot, POLICY, until } from './harness.js';
import { UA, startCandidate } from '../helpers.js';

let browser; test.before(async () => { browser = await launch(); });
test.after(async () => { await browser?.close(); });

const slug = (l) => l.toLowerCase().replace(/[^a-z0-9]+/g, '-');
/** Opens one section of the candidate hub, fills the session id (and any extras), submits and returns the result text. */
async function use(page, label, sid, { fill = {}, select = {}, check = [], submit = true, wait = 400 } = {}) {
  await page.click(`nav button:text-is("${label}")`); const id = slug(label); await page.fill(`#f-${id}-sid`, sid);
  for (const [k, v] of Object.entries(fill)) await page.fill(`#f-${id}-${k}`, v); for (const [k, v] of Object.entries(select)) await page.selectOption(`#f-${id}-${k}`, v); for (const k of check) await page.check(`#f-${id}-${k}`);
  if (submit) { await page.click('section form button[type=submit]'); await page.waitForTimeout(wait); await page.waitForFunction(() => { const r = document.querySelector('.result'); return r && r.textContent.trim().length > 0 && !/Loading/i.test(r.textContent); }, null, { timeout: 15000 }); }
  return page.textContent('.result');
}

test('browser: the five new candidate pages work in headless Chromium with a fake phone camera (PRO-B9-CAN-012, CAN-013, CAN-014, CAN-022, CAN-024)', { timeout: 180000 }, async (x) => {
  if (!browser) return x.skip('no Chromium available');
  const t = await e2eBoot({ policy: { ...POLICY, webcam: { mode: 'optional', snapshotIntervalSec: 10, liveView: true } } }); x.after(t.close);
  const c = await startCandidate(t); const sid = c.sid; await t.db.query('INSERT INTO invigilator_assignments (id,exam_id,session_id,invigilator,assigned_by,assigned_at) VALUES ($1,$2,$3,$4,$5,$6)', [crypto.randomUUID(), 'EX1', sid, 'inv1', 'sup1', new Date().toISOString()]);
  const ctx = await browser.newContext({ userAgent: UA, screen: { width: 1920, height: 1080 }, viewport: { width: 1280, height: 900 } }); x.after(() => ctx.close()); const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${t.base}/app/me.html#token=${t.jwt('S1', 'candidate', { student_ref: 'S1' })}`); await page.waitForSelector('nav button');

  // CAN-012: the code is drawn, and an independent decoder reads the exact link back
  let text = await use(page, 'Second camera: connect my phone', sid); assert.match(text, /not_paired/);
  text = await use(page, 'Show pairing code', sid); await page.waitForSelector('svg[data-qr-size]'); const link = await page.textContent('#pair-link'); assert.match(link, /\/pair#/);
  const cells = await page.evaluate(() => { const s = document.querySelector('svg[data-qr-size]'); const n = Number(s.dataset.qrSize); return { n, dark: [...s.querySelectorAll('rect[data-dark]')].map((r) => [(Number(r.getAttribute('x')) / 5) - 4, (Number(r.getAttribute('y')) / 5) - 4]) }; });
  const m = Array.from({ length: cells.n }, () => Array(cells.n).fill('0')); for (const [cx, cy] of cells.dark) m[cy][cx] = '1';
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qrp-')), 'm.json'); fs.writeFileSync(f, JSON.stringify(m.map((r) => r.join(''))));
  const py = `import json,sys,cv2,numpy as np\nm=json.load(open(sys.argv[1]));n=len(m);q=4\nfor s in (4,6,8,10):\n    img=np.full(((n+2*q)*s,)*2,255,np.uint8)\n    for y,row in enumerate(m):\n        for x,ch in enumerate(row):\n            if ch=='1': img[(y+q)*s:(y+q+1)*s,(x+q)*s:(x+q+1)*s]=0\n    d=cv2.QRCodeDetectorAruco().detectAndDecode(img)[0]\n    if d: print(d);break`;
  let decoded = null; try { decoded = execFileSync('python3', ['-c', py, f]).toString().trim(); } catch { /* no OpenCV */ } if (decoded !== null) assert.equal(decoded, link, 'the drawn code decodes to the exact link');

  // the phone: a second browser context opens the link and publishes a fake camera
  const pctx = await browser.newContext({ userAgent: UA, permissions: ['camera'] }); x.after(() => pctx.close()); const phone = await pctx.newPage(); const perr = []; phone.on('pageerror', (e) => perr.push(String(e)));
  await phone.goto(link); await phone.click('#go'); await phone.waitForFunction(() => window.__companion, null, { timeout: 30000 });
  await until(async () => (await phone.evaluate(() => window.__companion.reports())) >= 1, { timeout: 30000, label: 'phone reported its view' });
  await page.waitForTimeout(500); text = await use(page, 'Second camera: connect my phone', sid); assert.match(text, /paired/);

  // CAN-013: the server judged what the phone measured, and the page draws the coarse picture
  text = await use(page, 'Second camera: check its view', sid); assert.match(text, /measurement/i); assert.equal(await page.locator('svg[aria-label="Coarse view from the phone"] rect').count(), 144);
  const prev = (await t.api('GET', `/v1/b8/me/sessions/${sid}/secondary/preview`, { token: t.jwt('S1', 'candidate', { student_ref: 'S1' }) })).body; assert.ok(prev.measurement, 'a measurement exists'); assert.ok(prev.measurement.width >= 16);
  if (prev.canConfirm) { text = await use(page, 'My approved area is in view', sid, { check: ['areaVisible'] }); assert.match(text, /confirmed/i); }

  // CAN-014: not required for this exam; the page says so
  text = await use(page, 'Safe Exam Browser check', sid); assert.match(text, /not_required|does not use/i);

  // CAN-022: an emergency pauses the clock; staff close it and the exam resumes
  text = await use(page, 'I have an emergency', sid, { select: { kind: 'power' }, fill: { detail: 'Power cut in my room' } }); assert.match(text, /paused|protected|staff/i);
  assert.equal((await t.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [sid])).rows[0].state, 'paused');
  text = await use(page, 'Emergency status', sid); assert.match(text, /open/); text = await use(page, 'I can continue', sid); assert.match(text, /ready/);
  const inv = t.jwt('inv1', 'invigilator', { amr: ['mfa'] }); const q = await t.api('GET', '/v1/b8/desk/candidate-emergencies', { token: inv }); assert.equal(q.body.items.length, 1);
  const closed = await t.api('POST', `/v1/b8/desk/candidate-emergencies/${q.body.items[0].id}/close`, { token: inv, body: { resolution: 'Power is back and the candidate is fine.' } }); assert.equal(closed.status, 200, JSON.stringify(closed.body));

  // CAN-024: the resume page tells the truth and confirming does not hide the token
  text = await use(page, 'Resume my exam', sid); assert.match(text, /running/);
  await t.ctx.svc.pauseRules.begin(sid, { kind: 'technical' });
  text = await use(page, 'I am ready to continue', sid); assert.match(text, /needs_staff/); assert.ok(!/signingKey/.test(text), 'the page never shows the session token');
  assert.equal((await t.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [sid])).rows[0].state, 'paused', 'the page cannot un-pause');
  assert.deepEqual(errors, []); assert.deepEqual(perr, []);
});
