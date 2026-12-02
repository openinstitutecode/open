import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, e2eBoot, POLICY, until, startCandidatePage } from './harness.js';
import { UA } from '../helpers.js';

let browser; test.before(async () => { browser = await launch(); });
test.after(async () => { await browser?.close(); });

test('browser: identity photo is taken on the candidate page and confirmed by a human reviewer who sees the real image and checks the ID card (PRO-ID-002, ID-003, ID-005, ACC-004)', { timeout: 150000 }, async (x) => {
  if (!browser) return x.skip('no Chromium available');
  const t = await e2eBoot({ policy: { ...POLICY, identity: { methods: ['roster', 'photo_review'] } } }); x.after(t.close);
  const cctx = await browser.newContext({ permissions: ['camera', 'microphone'], userAgent: UA }); x.after(() => cctx.close()); const cp = await cctx.newPage(); const errs = []; cp.on('pageerror', (e) => errs.push(String(e))); cp.on('dialog', (d) => d.accept());
  await cp.goto(`${t.base}/app/candidate.html?exam=EX1#token=${t.jwt('S1', 'candidate', { student_ref: 'S1' })}`);
  await cp.click('#enter'); await cp.waitForSelector('#accept'); for (const b of await cp.$$('input[data-ack]')) await b.check(); await cp.click('#accept');
  await cp.waitForSelector('#id-take', { timeout: 30000 }); assert.equal(await cp.locator('#start').count(), 0, 'cannot start before identity is confirmed');
  await cp.waitForFunction(() => document.querySelector('#id-video').videoWidth > 0); await cp.click('#id-take'); await cp.waitForFunction(() => /Waiting for an invigilator/.test(document.querySelector('#id-status').textContent), null, { timeout: 20000 });
  // reviewer
  const rctx = await browser.newContext({ userAgent: UA }); x.after(() => rctx.close()); const rp = await rctx.newPage(); rp.on('pageerror', (e) => errs.push(String(e)));
  await rp.goto(`${t.base}/app/invigilator.html?exam=EX1#token=${t.jwt('eo1', 'exam_officer', { amr: ['mfa'] })}`);
  await rp.waitForSelector('[data-check]'); await rp.click('[data-check] >> text=View photo');
  await rp.waitForFunction(() => { const i = document.querySelector('[data-check] img'); return (i && !i.hidden && i.naturalWidth > 0) || /went wrong/.test(document.querySelector('[data-check]').textContent); }, null, { timeout: 15000 }); assert.ok(!/went wrong/.test(await rp.textContent('[data-check]')), await rp.textContent('[data-check]'));
  await rp.fill('[aria-label="Student ID number printed on the card"]', 'S1'); await rp.check('[aria-label="Photo matches the person"]'); await rp.check('[aria-label="Card looks genuine"]'); await rp.click('text=Submit ID check');
  await cp.waitForSelector('#start', { timeout: 30000 }); assert.match(await cp.textContent('#identity'), /identity was confirmed/);
  assert.equal((await t.db.query("SELECT status FROM identity_checks WHERE method='photo_review'")).rows[0].status, 'passed');
  assert.deepEqual(errs, []);
});

test('browser: lockdown guards in a real page — external links, new windows, file choice, screenshot key and print are stopped and reported (PRO-SEB-007, SEB-008, SEB-009, SEB-010, SEB-011, SEB-013)', { timeout: 120000 }, async (x) => {
  if (!browser) return x.skip('no Chromium available');
  const t = await e2eBoot({ policy: { ...POLICY, lockdown: { urlAllowlist: ['https://allowed.example'], clipboard: 'block', printing: 'block', screenCapture: 'block', uploads: 'block', navigation: { newWindows: 'block' } } } }); x.after(t.close);
  const { ctx, page, sid } = await startCandidatePage(browser, t); x.after(() => ctx.close());
  const before = page.url();
  await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<a id="ext" href="https://not-allowed.example/x">other site</a><input type="file" id="f" aria-label="file"><a id="ok" href="https://allowed.example/page">allowed</a>'); });
  await page.click('#ext'); await page.waitForTimeout(800); assert.equal(page.url(), before, 'navigation to a non-allowlisted host is cancelled');
  assert.equal(await page.evaluate(() => window.open('https://allowed.example/', '_blank')), null, 'window.open is refused');
  await page.setInputFiles('#f', { name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 x') }); await page.waitForFunction(() => document.querySelector('#f').value === '', null, { timeout: 8000 });
  await page.keyboard.press('PrintScreen'); await page.keyboard.press('Control+p');
  const types = await until(async () => { const r = (await t.db.query('SELECT DISTINCT type FROM proctoring_events WHERE session_id=$1', [sid])).rows.map((q) => q.type).join(' '); return ['navigation_blocked', 'file_transfer_blocked', 'screen_capture_attempt', 'print_attempt'].every((k) => r.includes(k)) ? r : null; }, { label: 'lockdown events' }).catch(async (e) => { throw new Error(e.message + ' got: ' + (await t.db.query('SELECT DISTINCT type FROM proctoring_events WHERE session_id=$1', [sid])).rows.map((q) => q.type).join(',')); });
  assert.ok(types);
  const sus = (await t.db.query("SELECT payload FROM proctoring_events WHERE session_id=$1 AND type='suspicious_request'", [sid])).rows; assert.deepEqual(sus.map((r) => r.payload), [], 'no request from the page was rejected as suspicious');
});
