// Batch G6 browser flows: drives real actions on the G6 pages in Chromium (open dialogs, fill fields, submit) and checks the result
// on screen and in the API. Needs the same setup as g6-browser-smoke.mjs, with scripts/dev-server-g6.js running.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const BR = process.env.BR_DIR || '/tmp/br';
const require = createRequire(`${BR}/`);
const puppeteer = require('puppeteer-core');
const chromium = (await import(require.resolve('@sparticuz/chromium'))).default;
const info = JSON.parse(fs.readFileSync(process.env.DEV_OUT || '/tmp/dev-tokens.json', 'utf8'));
const browser = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: [...chromium.args, '--no-sandbox'], headless: 'shell', defaultViewport: { width: 1280, height: 900 } });
const page = await browser.newPage();
const problems = [];
const results = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/429|40[0-9] \(|Failed to load resource/.test(m.text())) problems.push(`console: ${m.text().slice(0, 200)}`); });
page.on('response', (r) => { if (r.status() >= 400 && r.url().includes('/app/')) problems.push(`HTTP ${r.status()} ${r.url().replace(info.base, '')}`); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (path, method = 'GET', body) => (await fetch(info.base + path, { method, headers: { authorization: `Bearer ${info.tokens.admin}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
const go = async (hash, wait = 1800) => { await page.evaluate((x) => { location.hash = `#${x}`; }, hash); await sleep(wait); };
const clickText = async (text, { within = 'body', tag = 'button' } = {}) => {
  const ok = await page.evaluate((t, w, tg) => {
    const root = document.querySelector(w) || document.body;
    const el = [...root.querySelectorAll(tg)].find((b) => b.textContent.trim() === t && !b.disabled && b.offsetParent !== null);
    if (el) { el.click(); return true; } return false;
  }, text, within, tag);
  if (!ok) throw new Error(`no visible ${tag} named "${text}"`);
  await sleep(700);
};
const fill = async (label, value) => {
  const ok = await page.evaluate((l, v) => {
    const all = [...document.querySelectorAll('dialog input, dialog textarea, dialog select, [role=dialog] input, [role=dialog] textarea, [role=dialog] select, input, textarea, select')];
    const el = all.find((e) => (e.getAttribute('aria-label') || '') === l && e.offsetParent !== null);
    if (!el) return false;
    el.focus(); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true;
  }, label, value);
  if (!ok) throw new Error(`no field labelled "${label}"`);
};
const text = () => page.evaluate(() => document.body.innerText);
const step = async (name, fn) => { if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return; try { await fn(); results.push(`ok   ${name}`); } catch (e) { results.push(`FAIL ${name}: ${e.message}`); await page.screenshot({ path: `/tmp/shots/fail_${results.length}.png` }); } };

await page.goto(`${info.base}/app/g1.html#token=${info.tokens.admin}`);
await sleep(2500);

await step('Services: set an owner with the version check', async () => {
  await go('/admin/platform/services');
  const first = (await api('/v1/admin/services')).services[0];
  await clickText('Set owner');
  await fill('Team or person who owns it', 'Platform team');
  await fill('Who to call when it fails and the owner does not answer', 'Duty phone Nairobi');
  await clickText('Save owner');
  await sleep(1000);
  const after = (await api('/v1/admin/services')).services.filter((s) => s.owner === 'Platform team');
  if (!after.length) throw new Error('owner was not saved');
  const v = await api(`/v1/admin/b6/versions/service_ownership/${after[0].id}`);
  if (v.version < 1) throw new Error('version did not advance');
});

await step('Messages: publish a new template version and see the diff', async () => {
  await go('/admin/platform/notification-templates');
  await page.evaluate(() => { [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Change')[0]?.click(); });
  await sleep(1200);
  await fill('Subject line', `Your exam is almost here ${Date.now()}`);
  await clickText('Publish new version');
  await sleep(1200);
  const hist = await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'History')[0]?.click());
  await sleep(1500);
  const t = await text();
  if (!/Version \d+/.test(t)) throw new Error('history did not show a version');
  if (!(await page.$('.g6-diff-add, .g6-diff-del'))) throw new Error('no diff marks shown');
});

await step('Messages: reject an unknown placeholder', async () => {
  await page.keyboard.press('Escape'); await sleep(500);
  await go('/admin/platform/notification-templates');
  await clickText('New template');
  await fill('Template code', 'g6_test_note');
  await fill('Language', 'en');
  await fill('What it is for', 'exam_reminder');
  await fill('Subject line', 'Hello {{nonsense}}');
  await fill('Message', 'Body');
  await clickText('Publish');
  await sleep(900);
  if (!/not known/.test(await text())) throw new Error('unknown placeholder was not refused');
  await page.keyboard.press('Escape');
});

await step('Messages: stop a queued message', async () => {
  await go('/admin/platform/notifications');
  const left = (await api('/v1/admin/notifications?status=queued&limit=5')).items.length;
  if (!left) throw new Error('no queued message left to stop (restart the dev server)');
  await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].find((r) => /Waiting to go/.test(r.textContent))?.click());
  await sleep(1500);
  await clickText('Stop this message');
  await sleep(600);
  await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Stop it')[0]?.click());
  await sleep(1200);
  const after = (await api('/v1/admin/notifications?status=queued&limit=5')).items.length;
  if (after !== left - 1) throw new Error(`message not stopped: ${left} queued before, ${after} after`);
});

await step('API: mark an address as going away, then keep it', async () => {
  await go('/admin/platform/api');
  await page.evaluate(() => [...document.querySelectorAll('[role=tab]')].find((t) => t.textContent.trim() === 'Going away')?.click());
  await sleep(1200);
  await clickText('Mark an address as going away');
  await sleep(500);
  await page.evaluate(() => { const i = [...document.querySelectorAll('input')].filter((e) => e.offsetParent !== null && (e.type === 'search' || /address/i.test(e.getAttribute('aria-label') || ''))).pop(); i.value = '/v1/admin/b6/logs'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await sleep(700);
  await page.evaluate(() => document.querySelector('.g6-pick-list button')?.click());
  await sleep(900);
  await fill('Going away since', new Date().toISOString().slice(0, 10));
  await fill('What to use instead', '/v1/admin/b6/diagnostics');
  await clickText('Mark as going away');
  await sleep(1200);
  let d = (await api('/v1/admin/api/deprecations')).deprecated;
  if (!d.length) throw new Error('not marked');
  await clickText('Keep it');
  await sleep(600);
  await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Keep it' && b.className.includes('primary'))[0]?.click());
  await sleep(1200);
  d = (await api('/v1/admin/api/deprecations')).deprecated;
  if (d.length) throw new Error('deprecation was not withdrawn');
});

await step('AI controls: switch an ability off with a reason, then back on', async () => {
  await go('/admin/platform/ai-controls');
  const cards = await page.evaluate(() => [...document.querySelectorAll('.g6-switches > *')].length);
  if (cards < 5) throw new Error(`expected 5 ability cards, found ${cards}`);
  await page.evaluate(() => { const c = [...document.querySelectorAll('.g6-switches > *')].find((x) => /Camera blocked/.test(x.textContent)); [...c.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Switch off').click(); });
  await sleep(800);
  await clickText('Switch off', { within: 'dialog, [role=dialog]' }).catch(() => {});
  await sleep(500);
  if (!/at least 10|Enter why|Why/i.test(await text())) throw new Error('reason prompt not shown');
  await fill('Why', 'Camera model flagged too many dark rooms');
  await page.evaluate(() => { const d = document.querySelector('dialog[open], [role=dialog]'); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Switch off').click(); });
  await sleep(1500);
  let k = (await api('/v1/admin/ai/kill-switches')).switches.find((x) => x.capability === 'obstruction');
  if (!k || !k.disabled) throw new Error('ability was not switched off');
  await page.evaluate(() => { const c = [...document.querySelectorAll('.g6-switches > *')].find((x) => /Camera blocked/.test(x.textContent)); [...c.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Switch on').click(); });
  await sleep(800);
  await fill('Why', 'Model fixed and retested on dark rooms');
  await page.evaluate(() => { const d = document.querySelector('dialog[open], [role=dialog]'); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Switch on').click(); });
  await sleep(1500);
  k = (await api('/v1/admin/ai/kill-switches')).switches.find((x) => x.capability === 'obstruction');
  if (k.disabled) throw new Error('ability was not switched back on');
});

await step('Build check: record the build, then compare it with what is running', async () => {
  await go('/admin/platform/build-check');
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].filter((x) => x.textContent.trim() === 'Record this build' && x.offsetParent !== null)[0]; b.click(); });
  await sleep(700);
  await page.evaluate(() => { const d = document.querySelector('dialog[open], [role=dialog]'); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Record it').click(); });
  await sleep(6000);
  const m = (await api('/v1/admin/b6/build-manifests')).manifests;
  if (!m.length) throw new Error('no build was recorded');
  await go('/admin/platform/build-check', 2500);
  await clickText('Compare with what is running');
  await sleep(6000);
  if (!/matches the record|different from the record/.test(await text())) throw new Error('no comparison result shown');
});

await step('Record versions: choose a kind and a service, see its version', async () => {
  await go('/admin/platform/record-versions');
  await page.select('#g6-rv-entity', 'service_ownership');
  await sleep(1500);
  const first = await page.$eval('#g6-rv-id option:nth-child(2)', (o) => o.value);
  await page.select('#g6-rv-id', first);
  await sleep(1200);
  if (!/Version \d+|Never changed/.test(await text())) throw new Error('version not shown');
});

await step('On call: add a shift, then reject an overlapping one', async () => {
  await go('/admin/integration/on-call');
  await clickText('Put someone on call');
  await fill('For which part', 'database');
  await fill('Who', 'Wanjiru Kamau');
  await fill('Phone number or e-mail', '+254 700 123 456');
  await page.evaluate(() => { const d = document.querySelector('dialog[open], [role=dialog]'); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add the shift').click(); });
  await sleep(1500);
  const r = (await api('/v1/admin/b7/oncall')).roster.find((x) => x.unit === 'database');
  if (!r.onCall || r.onCall.person !== 'Wanjiru Kamau') throw new Error('shift was not added');
  await clickText('Put someone on call');
  await fill('For which part', 'database');
  await fill('Who', 'Someone Else');
  await fill('Phone number or e-mail', 'else@example.com');
  await page.evaluate(() => { const d = document.querySelector('dialog[open], [role=dialog]'); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add the shift').click(); });
  await sleep(1200);
  if (!/clashes with another shift/.test(await text())) throw new Error('overlap was not explained');
  await page.keyboard.press('Escape');
});

await step('Runbooks: write one, follow it step by step, finish it', async () => {
  await go('/admin/integration/on-call');
  await page.evaluate(() => [...document.querySelectorAll('[role=tab]')].find((t) => t.textContent.trim() === 'Runbooks').click());
  await sleep(1500);
  await clickText('Write a runbook');
  await fill('Code', 'RB-G6-TEST');
  await fill('What goes wrong', 'The database stops answering');
  await fill('Steps, one per line', 'Check the connection count\nRestart the connection pool\nTell the invigilators');
  await page.evaluate(() => { const d = document.querySelector('dialog[open], [role=dialog]'); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Save runbook').click(); });
  await sleep(1500);
  if (!(await api('/v1/admin/b7/runbooks')).runbooks.some((r) => r.code === 'RB-G6-TEST')) throw new Error('runbook not saved');
  await page.evaluate(() => { const row = [...document.querySelectorAll('tbody tr')].find((r) => /RB-G6-TEST/.test(r.textContent)); [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Follow it').click(); });
  await sleep(2000);
  for (let i = 0; i < 3; i += 1) {
    await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Done, next' && b.offsetParent !== null)[0].click());
    await sleep(700);
    await page.evaluate(() => { const d = [...document.querySelectorAll('dialog[open], [role=dialog]')].pop(); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Record it').click(); });
    await sleep(1200);
  }
  await clickText('Finish this run');
  await sleep(600);
  await page.evaluate(() => { const d = [...document.querySelectorAll('dialog[open], [role=dialog]')].pop(); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Finish').click(); });
  await sleep(1500);
  const runs = (await api('/v1/admin/b7/runbook-runs?limit=5')).runs;
  if (!runs[0] || runs[0].outcome !== 'resolved') throw new Error(`run not finished: ${JSON.stringify(runs[0])}`);
});

await step('Service levels: change a promise in percent, refuse a fraction', async () => {
  await page.keyboard.press('Escape'); await sleep(500);
  await go('/admin/integration/service-levels', 3500);
  const clickCard = async (re) => page.evaluate((src) => { const c = [...document.querySelectorAll('.g6-promises > *')].find((x) => new RegExp(src).test(x.textContent)); [...c.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Change the promise').click(); }, re.source);
  await clickCard(/Submitted exams are accepted/);
  await sleep(800);
  await fill('Target (percent)', '0.995');
  await page.evaluate(() => { const d = [...document.querySelectorAll('dialog[open], [role=dialog]')].pop(); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Save the promise').click(); });
  await sleep(900);
  const before = (await api('/v1/admin/b7/slos')).objectives.find((o) => o.sli === 'submission_success');
  if (before.target === 0.995) throw new Error('a fraction was accepted as the target');
  await fill('Target (percent)', '99.95');
  await page.evaluate(() => { const d = [...document.querySelectorAll('dialog[open], [role=dialog]')].pop(); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Save the promise').click(); });
  await sleep(1500);
  const after = (await api('/v1/admin/b7/slos')).objectives.find((o) => o.sli === 'submission_success');
  if (after.target !== 99.95) throw new Error(`target is ${after.target}`);
});

await step('School portal: add a message shape, refuse a lower version, check a partner’s expectations', async () => {
  await page.keyboard.press('Escape'); await sleep(400);
  await go('/admin/integration/portal');
  await page.evaluate(() => [...document.querySelectorAll('[role=tab]')].find((t) => t.textContent.trim() === 'Agreed shapes').click());
  await sleep(1500);
  const last = () => [...document.querySelectorAll('dialog[open], [role=dialog]')].pop();
  await clickText('Add a version');
  await fill('Name of the message', 'exam.outcome');
  await page.evaluate(() => { const d = [...document.querySelectorAll('dialog[open], [role=dialog]')].pop(); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add the version').click(); });
  await sleep(1500);
  const c = (await api('/v1/admin/b7/integration/contracts')).contracts;
  if (!c.some((x) => x.name === 'exam.outcome' && x.version === 1)) throw new Error('shape not added');
  await clickText('Add a version');
  await fill('Name of the message', 'exam.outcome');
  await fill('Version number', '1');
  await page.evaluate(() => { const d = [...document.querySelectorAll('dialog[open], [role=dialog]')].pop(); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add the version').click(); });
  await sleep(1200);
  if (!/higher version number/.test(await text())) throw new Error('a repeated version number was not explained');
  await page.keyboard.press('Escape'); await sleep(500);
  await clickText('Check what a partner expects');
  await page.evaluate(() => { const d = [...document.querySelectorAll('dialog[open], [role=dialog]')].pop(); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Check').click(); });
  await sleep(1500);
  if (!/school-portal/.test(await text())) throw new Error('partner check result not shown');
});

await step('Media: open a session, ask whether a stream may be watched, get the reason in words', async () => {
  await page.keyboard.press('Escape'); await sleep(400);
  await go('/admin/integration/media', 3000);
  await page.evaluate(() => document.querySelector('table tbody tr')?.click());
  await sleep(2500);
  if (!/How good the picture has been/.test(await text())) throw new Error('session drawer did not open');
  await clickText('Can this be watched live?');
  await sleep(700);
  await fill('Why you want to see it', 'Candidate says camera is frozen');
  await page.evaluate(() => { const d = [...document.querySelectorAll('dialog[open], [role=dialog]')].pop(); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Ask').click(); });
  await sleep(1800);
  if (!/You may( not)? watch the camera/.test(await text())) throw new Error('no answer shown');
  await page.keyboard.press('Escape'); await sleep(300); await page.keyboard.press('Escape');
});

await step('Media: the network path test explains what is missing', async () => {
  await go('/admin/integration/media', 2500);
  await page.evaluate(() => [...document.querySelectorAll('[role=tab]')].find((t) => t.textContent.trim() === 'Network path').click());
  await sleep(1500);
  await clickText('Test the network path now');
  await sleep(2500);
  if (!/relay server|TURN/i.test(await text())) throw new Error('missing relay was not explained');
});

await step('Operations tools: a missing backup folder is explained, not a bare 400', async () => {
  await page.keyboard.press('Escape'); await sleep(300);
  await go('/admin/integration/operations-tools', 2500);
  await page.evaluate(() => [...document.querySelectorAll('[role=tab]')].find((t) => t.textContent.trim() === 'Backups').click());
  await sleep(1200);
  await clickText('Check a backup');
  await sleep(600);
  await fill('Folder the backup is in', '/no/such/backup');
  await page.evaluate(() => { const d = [...document.querySelectorAll('dialog[open], [role=dialog]')].pop(); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Check it').click(); });
  await sleep(1500);
  if (!/not found on the server|Check the path/i.test(await text())) throw new Error('missing folder was not explained');
  await page.keyboard.press('Escape');
});

await step('Speed checks: a heavy test is refused while a candidate is writing', async () => {
  await go('/admin/integration/performance', 3000);
  await page.evaluate(() => [...document.querySelectorAll('[role=tab]')].find((t) => t.textContent.trim() === 'Benchmarks').click());
  await sleep(1500);
  const live = (await api('/v1/admin/sessions?state=active&limit=1')).counts.active || 0;
  if (!live) throw new Error('the seeded data should have a candidate writing');
  await clickText('Record a baseline');
  await sleep(800);
  if (!/An exam is being written/.test(await text())) throw new Error('the heavy test was not refused during an exam');
  const before = (await api('/v1/admin/b7/perf/benchmarks')).results[0].status;
  if (before !== 'no_baseline') throw new Error('a baseline was recorded although an exam was being written');
});

await step('Sign-in: provider metadata is checked with the fields the server reads, and a wrong issuer is explained', async () => {
  await go('/admin/integration/sign-in', 2500);
  const doc = { issuer: 'https://login.example.ac.ke', authorization_endpoint: 'https://login.example.ac.ke/auth', token_endpoint: 'https://login.example.ac.ke/token', jwks_uri: 'https://login.example.ac.ke/jwks', response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'], code_challenge_methods_supported: ['S256'] };
  const submit = async (issuer) => {
    await clickText('Check metadata');
    await sleep(600);
    await fill('The provider’s address', issuer);
    await fill('The metadata document', JSON.stringify(doc));
    await page.evaluate(() => { const d = [...document.querySelectorAll('dialog[open], [role=dialog]')].pop(); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Check it').click(); });
    await sleep(1500);
  };
  await submit('https://login.example.ac.ke');
  if (!/metadata is usable/.test(await text())) throw new Error('good metadata was not reported usable: ' + (await text()).slice(0, 300));
  await submit('https://other.example.ac.ke');
  if (!/not the address you gave|different issuer|could be accepted/i.test(await text())) throw new Error('a wrong issuer was not explained');
});

await step('Staffing plan: roster two people, see the shortfall close, refuse a duplicate', async () => {
  await go('/planning/staffing', 2500);
  const plan = async () => (await api('/v1/g6/staffing?days=30')).exams[0];
  const before = (await plan()).onHand;
  for (const who of ['Wanjiru Kamau', 'Wanjiru Kamau']) {
    await clickText('Roster an invigilator');
    await sleep(600);
    await fill('Who', who);
    await page.evaluate(() => { const d = [...document.querySelectorAll('dialog[open], [role=dialog]')].pop(); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add to the roster').click(); });
    await sleep(1400);
  }
  if (!/already on this exam/.test(await text())) throw new Error('the duplicate was not explained');
  await page.keyboard.press('Escape'); await sleep(400);
  if ((await plan()).onHand !== before + 1) throw new Error('exactly one person should have been added');
  await clickText('Change the ratio (25)');
  await sleep(600);
  await fill('Candidates for each invigilator', '3');
  await page.evaluate(() => { const d = [...document.querySelectorAll('dialog[open], [role=dialog]')].pop(); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Save').click(); });
  await sleep(1000);
  if ((await plan()).ratio === 3) throw new Error('a ratio of 3 was accepted');
  await fill('Candidates for each invigilator', '2');
  await page.keyboard.press('Escape');
});

await step('Review turnaround: set a faster tier with a reason', async () => {
  await page.keyboard.press('Escape'); await sleep(300);
  await go('/planning/turnaround', 2500);
  await clickText('Change tier');
  await sleep(700);
  await fill('Tier', 'urgent');
  await fill('Why', 'Licensing exam, results needed the same day');
  await page.evaluate(() => { const d = [...document.querySelectorAll('dialog[open], [role=dialog]')].pop(); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Save the tier').click(); });
  await sleep(1500);
  const e = (await api('/v1/g6/turnaround')).exams.find((x) => x.tier === 'urgent');
  if (!e) throw new Error('tier not saved');
});

await browser.close();
console.log(results.join('\n'));
console.log(problems.length ? `\n${problems.length} page problem(s):\n${problems.join('\n')}` : '\nNo page errors or console errors.');
process.exit(results.some((r) => r.startsWith('FAIL')) || problems.length ? 1 : 0);
