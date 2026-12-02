import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, e2eBoot, POLICY, until, startCandidatePage } from './harness.js';
import { UA } from '../helpers.js';

let browser; test.before(async () => { browser = await launch(); });
test.after(async () => { await browser?.close(); });

const decodeQr = (png) => { try { return execFileSync('python3', ['-c', 'import sys,cv2;i=cv2.imread(sys.argv[1]);d=cv2.QRCodeDetectorAruco();print(d.detectAndDecode(i)[0])', png]).toString().trim(); } catch { return null; } };

test('browser: invigilator console shows the candidate and receives live video over real WebRTC; second camera pairs from the QR code (PRO-LIVE-001, LIVE-004, LIVE-007, CAM-003, 2CAM-005, 2CAM-010, ACC-003)', { timeout: 150000 }, async (x) => {
  if (!browser) return x.skip('no Chromium available');
  const t = await e2eBoot({ policy: POLICY }); x.after(t.close);
  const cand = await startCandidatePage(browser, t); x.after(() => cand.ctx.close());
  // ── invigilator
  const ictx = await browser.newContext({ userAgent: UA }); x.after(() => ictx.close()); const ip = await ictx.newPage(); const ierr = []; ip.on('pageerror', (e) => ierr.push(String(e)));
  const as = await t.api('POST', `/v1/sessions/${cand.sid}/assign`, { token: t.jwt('sup1', 'supervisor', { amr: ['mfa'] }), body: { invigilator: 'inv1' } }); assert.equal(as.status, 200, JSON.stringify(as.body));
  await ip.goto(`${t.base}/app/invigilator.html?exam=EX1#token=${t.jwt('inv1', 'invigilator')}`);
  await ip.waitForSelector('tr[data-session]'); assert.match(await ip.textContent('#summary'), /1 candidates/);
  await ip.click('tr[data-session] button'); await ip.waitForSelector('#candidate-view');
  assert.match(await ip.textContent('#candidate-view'), /Candidate S1/);
  await ip.click('#send-message'); await until(async () => (await t.db.query("SELECT 1 FROM warnings WHERE session_id=$1", [cand.sid])).rows.length, { label: 'message sent' });
  // the candidate page announces it
  await cand.page.waitForSelector('[data-testid=warning]', { timeout: 15000 });
  // live webcam over WebRTC: needs a reason, then frames must actually arrive
  await ip.click('[data-feed=primary_cam]'); assert.ok(await ip.evaluate(() => document.querySelector('#purpose') === document.activeElement), 'asks for a reason first');
  await ip.fill('#purpose', 'Checking the candidate camera during the exam'); await ip.click('[data-feed=primary_cam]');
  await ip.waitForFunction(() => { const v = document.querySelector('#feeds video'); return v && v.videoWidth > 0 && !v.paused; }, null, { timeout: 40000 });
  const watched = (await t.db.query('SELECT COUNT(*) AS n FROM media_viewers v JOIN media_rooms r ON r.id=v.room_id WHERE r.session_id=$1 AND v.purpose LIKE $2', [cand.sid, 'Checking%'])).rows[0]; assert.ok(Number(watched.n) >= 1, 'live viewing is audited');
  // ── second camera: QR on the candidate screen decodes to the pairing URL, the phone page redeems it
  await cand.page.click('#pair-phone'); await cand.page.waitForSelector('#qr svg'); const url = await cand.page.textContent('#pair-url'); assert.match(url, /\/pair#[\w-]+/);
  const png = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qr-')), 'qr.png'); await cand.page.locator('#qr svg').screenshot({ path: png });
  assert.equal(decodeQr(png), url, 'the QR image on screen decodes to the pairing URL');
  assert.match(await cand.page.locator('#qr svg').getAttribute('aria-label'), /QR code/);
  const pctx = await browser.newContext({ permissions: ['camera'], userAgent: UA }); x.after(() => pctx.close()); const phone = await pctx.newPage(); const perr = []; phone.on('pageerror', (e) => perr.push(String(e)));
  await phone.goto(url); assert.equal(new URL(phone.url()).hash, '', 'token leaves the address bar'); await phone.click('#go');
  await phone.waitForFunction(() => /Connected/.test(document.querySelector('#phone-status')?.textContent || ''), null, { timeout: 30000 });
  await cand.page.waitForSelector('#placement-diagram svg[role=img]'); assert.match(await cand.page.locator('#placement-diagram svg title').textContent(), /second camera/i);
  await cand.page.click('#confirm-phone', { timeout: 20000 }); await cand.page.waitForFunction(() => /you confirmed/.test(document.querySelector('#ownership').textContent));
  const dev = await until(async () => (await t.db.query("SELECT role, status FROM proctoring_devices WHERE session_id=$1 AND role='secondary_camera'", [cand.sid])).rows[0], { label: 'phone device' }); assert.equal(dev.status, 'active');
  await ip.click('tr[data-session] button'); await ip.waitForFunction(() => /secondary cam/i.test(document.querySelector('#board')?.textContent || ''), null, { timeout: 15000 });
  // the one-time token cannot be reused
  const again = await pctx.newPage(); await again.goto(url); await again.click('#go'); await again.waitForFunction(() => document.querySelector('#main [role=alert]'), null, { timeout: 15000 });
  assert.deepEqual([...ierr, ...perr, ...cand.page.errors], []);
});

test('browser: administration pages — policy preview/save, templates, costs, operations and authenticator enrolment (PRO-ADM-001, ADM-002, ADM-011, ADM-014, SEC-002, ACC-003)', { timeout: 120000 }, async (x) => {
  if (!browser) return x.skip('no Chromium available');
  const t = await e2eBoot({ policy: POLICY }); x.after(t.close);
  const ctx = await browser.newContext({ userAgent: UA }); x.after(() => ctx.close()); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e))); p.on('dialog', (d) => d.accept());
  await p.goto(`${t.base}/app/admin.html#token=${t.jwt('adm1', 'admin', { amr: ['mfa'] })}`);
  await p.waitForSelector('#p-preview'); await p.fill('#p-scope', 'EX1'); await p.fill('#p-settings', '{"webcam":{"mode":"required","snapshotIntervalSec":30,"liveView":true}}');
  await p.click('#p-preview'); await p.waitForSelector('#p-result [data-json], #p-result .banner'); assert.match(await p.textContent('#p-result'), /Preview only/);
  assert.equal(Number((await t.db.query("SELECT COUNT(*) AS n FROM proctoring_policies WHERE scope_ref='EX1'")).rows[0].n), 1, 'preview saved nothing');
  await p.fill('#p-note', 'Longer snapshot interval for the e2e'); await p.click('#p-save'); await p.waitForFunction(() => /Saved\./.test(document.querySelector('#p-result').textContent));
  await p.click('#tab-Templates'); await p.waitForSelector('#t-save'); await p.fill('#t-name', 'Open-book quiz'); await p.fill('#t-desc', 'Light monitoring'); await p.click('#t-save'); await p.waitForFunction(() => /Open-book quiz/.test(document.querySelector('#t-list').textContent));
  await p.click('#tab-Costs'); await p.waitForSelector('#cost-empty, #cost-table');
  await p.click('#tab-Operations'); await p.waitForSelector('#no-alerts, #ops-alerts');
  await p.click('#tab-Security'); await p.waitForSelector('#mfa-enrol'); await p.click('#mfa-enrol'); const secret = await p.textContent('#mfa-secret');
  await p.fill('#mfa-code', t.ctx.svc.mfa.totpFor(secret)); await p.click('#mfa-confirm'); await p.waitForFunction(() => /is on for your account/.test(document.querySelector('#mfa-out').textContent));
  // basic accessibility properties of every page: language, landmarks, labelled controls, live regions, no colour-only status
  for (const u of ['candidate.html', 'invigilator.html', 'admin.html', 'pair.html']) {
    await p.goto(`${t.base}/app/${u}`); const r = await p.evaluate(() => ({ lang: document.documentElement.lang, main: !!document.querySelector('main'), polite: !!document.querySelector('[aria-live=polite]'), assertive: !!document.querySelector('[role=alert]'), skip: !!document.querySelector('a[href="#main"]'), unlabeled: [...document.querySelectorAll('input,select,textarea,button')].filter((e) => !(e.getAttribute('aria-label') || e.textContent.trim() || e.labels?.length)).length }));
    assert.deepEqual(r, { lang: 'en', main: true, polite: true, assertive: true, skip: true, unlabeled: 0 }, u);
  }
  assert.deepEqual(errs, []);
});
