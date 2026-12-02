// Real-browser test harness: headless Chromium (Playwright) with FAKE camera, microphone and screen devices. Tests skip when no browser is available.
// What this proves: the page code runs in a real browser engine, real WebRTC, real MediaRecorder, real getUserMedia/getDisplayMedia against fake devices.
// What it does NOT prove: behaviour with real cameras, phones, other operating systems, real networks, or Safe Exam Browser.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { boot, seedExam } from '../helpers.js';

export async function launch() {
  let pw; try { const root = process.env.PLAYWRIGHT_ROOT || execSync('npm root -g', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); pw = createRequire(root + '/')('playwright'); } catch { return null; }
  try {
    return await pw.chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--auto-select-desktop-capture-source=Entire screen', '--disable-features=WebRtcHideLocalIpsWithMdns', '--allow-loopback-in-peer-connection', '--no-sandbox'] });
  } catch { return null; }
}

/** Server on a real port with the real clock, an exam, a roster and an exam-level policy. */
export async function e2eBoot({ policy = {}, examId = 'EX1', students = ['S1'] } = {}) {
  const t = await boot({ realClock: true });
  t.ctx.config.publicBaseUrl = t.base; // 127.0.0.1 is a secure context, so getUserMedia works over plain http in tests
  await seedExam(t, { examId, students });
  const admin = t.jwt('adm1', 'admin', { amr: ['mfa'] });
  const r = await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'exam', scopeRef: examId, settings: policy, changeNote: 'browser test policy' } });
  if (r.status !== 200) { await t.close(); throw new Error('policy: ' + JSON.stringify(r.body)); }
  return t;
}
export const POLICY = {
  webcam: { mode: 'required', snapshotIntervalSec: 10, liveView: true }, microphone: { mode: 'optional' }, screen: { mode: 'required', recording: false },
  secondaryCamera: { mode: 'optional', approvedArea: 'The desk surface in front of you and your keyboard' }, liveInvigilation: { enabled: true }, ai: { acceptClientIndicators: true },
  privacy: { justifications: { webcam: 'Verify the registered candidate is the one sitting the paper', secondaryCamera: 'Show the desk area where the permitted materials sit', microphone: 'Detect a second person speaking in the room', screen: 'Confirm only the examination is open on the screen' } },
};
export const until = async (fn, { timeout = 20000, every = 250, label = 'condition' } = {}) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > timeout) throw new Error('timed out waiting for ' + label); await new Promise((r) => setTimeout(r, every)); } };

import { UA } from '../helpers.js';
/** Opens the candidate page and walks it to the running exam. Returns { ctx, page, sid }. */
export async function startCandidatePage(browser, t, { student = 'S1', examId = 'EX1' } = {}) {
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], userAgent: UA }); const page = await ctx.newPage(); page.on('dialog', (d) => d.accept());
  page.errors = []; page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(`${t.base}/app/candidate.html?exam=${examId}#token=${t.jwt(student, 'candidate', { student_ref: student })}`);
  await page.click('#enter'); await page.waitForSelector('#accept'); for (const b of await page.$$('input[data-ack]')) await b.check(); await page.click('#accept');
  await page.waitForSelector('#start', { timeout: 30000 }); await page.click('#start'); await page.waitForFunction(() => window.__proctor?.lockdownReady, null, { timeout: 30000 });
  const sid = (await t.db.query('SELECT id FROM proctoring_sessions WHERE student_ref=$1', [student])).rows[0].id; return { ctx, page, sid };
}
