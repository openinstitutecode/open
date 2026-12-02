// Batch G6 browser smoke: opens administrator pages in a real Chromium, opens every tab of each page, and reports page errors,
// console errors and failed API calls. Optionally saves a screenshot of each page and tab.
// Needs: puppeteer-core and @sparticuz/chromium installed in BR_DIR (default /tmp/br), and scripts/dev-server-g3.js running.
// Usage: node scripts/g6-browser-smoke.mjs [--shots dir] [--role admin] /admin/platform/services /admin/platform/resources
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const BR = process.env.BR_DIR || '/tmp/br';
const require = createRequire(`${BR}/`);
const puppeteer = require('puppeteer-core');
const chromium = (await import(require.resolve('@sparticuz/chromium'))).default;

const args = process.argv.slice(2);
const opt = (name, d) => { const i = args.indexOf(name); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const shots = opt('--shots', null);
const role = opt('--role', 'admin');
const wait = Number(opt('--wait', 1800));
const pages = args;
const info = JSON.parse(fs.readFileSync(process.env.DEV_OUT || '/tmp/dev-tokens.json', 'utf8'));
if (shots) fs.mkdirSync(shots, { recursive: true });

const browser = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: [...chromium.args, '--no-sandbox'], headless: 'shell', defaultViewport: { width: 1280, height: 900 } });
const page = await browser.newPage();
const problems = [];
let cur = '';
page.on('pageerror', (e) => problems.push([cur, 'pageerror', String(e.message).slice(0, 240)]));
page.on('console', (m) => { if (m.type() === 'error' && !/429/.test(m.text())) problems.push([cur, 'console', m.text().slice(0, 240)]); });
page.on('response', (r) => { if (r.status() >= 400 && r.status() !== 429) problems.push([cur, `HTTP ${r.status()}`, r.url().replace(info.base, '').slice(0, 160)]); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await page.goto(`${info.base}/app/g1.html#token=${info.tokens[role]}`);
await sleep(2500);
const report = [];
for (const p of pages) {
  cur = p;
  await page.evaluate((h) => { location.hash = `#${h}`; }, p);
  await sleep(wait);
  const slug = p.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '');
  const text = await page.evaluate(() => (document.querySelector('main') || document.body).innerText);
  const tabsFound = await page.$$eval('[role=tab]', (els) => els.map((e) => e.textContent.trim().slice(0, 40)));
  report.push({ page: p, chars: text.trim().length, tabs: tabsFound });
  if (shots) await page.screenshot({ path: path.join(shots, `${slug}.png`), fullPage: true });
  for (let i = 1; i < tabsFound.length; i += 1) {
    cur = `${p} [${tabsFound[i]}]`;
    const tabs = await page.$$('[role=tab]');
    if (!tabs[i]) break;
    await tabs[i].click();
    await sleep(wait);
    if (shots) await page.screenshot({ path: path.join(shots, `${slug}__${i}.png`), fullPage: true });
  }
}
await browser.close();
for (const r of report) console.log(`${r.chars > 60 ? 'ok   ' : 'EMPTY'} ${r.page}  (${r.chars} chars; tabs: ${r.tabs.join(' | ') || 'none'})`);
console.log(problems.length ? `\n${problems.length} problem(s):` : '\nNo page errors, console errors or failed requests.');
for (const [where, kind, msg] of problems) console.log(` - ${where}: ${kind}: ${msg}`);
process.exit(problems.length ? 1 : 0);
