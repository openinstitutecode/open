import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, e2eBoot } from './harness.js';
import { UA, startCandidate } from '../helpers.js';

let browser; test.before(async () => { browser = await launch(); });
test.after(async () => { await browser?.close(); });

const PAGES = [
  { path: '/app/console.html', user: ['adm1', 'admin', {}], name: 'administrator console' },
  { path: '/app/desk.html', user: ['inv1', 'invigilator', {}], name: 'invigilator desk' },
  { path: '/app/review.html', user: ['rev1', 'reviewer', {}], name: 'reviewer workspace' },
  { path: '/app/me.html', user: ['S1', 'candidate', { student_ref: 'S1' }], name: 'candidate hub' },
];

test('browser sweep: every section of the four console pages opens in Chromium without a script error or a server error (smoke evidence for PRO-B8 pages, PRO-B9-CAN-012..024)', { timeout: 240000 }, async (x) => {
  if (!browser) return x.skip('no Chromium available');
  const t = await e2eBoot({}); x.after(t.close); const c = await startCandidate(t); void c; const summary = {};
  for (const pg of PAGES) {
    const ctx = await browser.newContext({ userAgent: UA, screen: { width: 1920, height: 1080 } }); const page = await ctx.newPage(); const errors = []; const bad = []; let requests = 0;
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 200))); page.on('response', (r) => { if (r.url().includes('/v1/')) { requests++; if (r.status() >= 500) bad.push(`${r.status()} ${r.request().method()} ${r.url().replace(t.base, '')}`); } });
    const [sub, role, extra] = pg.user; await page.goto(`${t.base}${pg.path}#token=${t.jwt(sub, role, { amr: ['mfa'], ...extra })}`); await page.waitForSelector('nav button', { timeout: 15000 });
    const labels = await page.$$eval('nav button', (bs) => bs.map((b) => b.textContent.trim())); assert.ok(labels.length >= 5, `${pg.name} has sections`);
    for (const label of labels) { await page.click(`nav button:text-is("${label.replace(/"/g, '\\"')}")`); await page.waitForTimeout(120); }
    await page.waitForTimeout(500); const heading = await page.textContent('h1'); assert.ok(heading && heading.length > 2, `${pg.name} has a heading`);
    assert.deepEqual(errors, [], `${pg.name}: script errors`); assert.deepEqual(bad, [], `${pg.name}: server errors`); summary[pg.name] = { sections: labels.length, requests }; await ctx.close();
  }
  console.log('console sweep:', JSON.stringify(summary)); assert.ok(Object.values(summary).reduce((a, v) => a + v.sections, 0) >= 100, 'a hundred or more sections were opened');
});
