import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { launch, e2eBoot, until } from './harness.js';
import { UA } from '../helpers.js';

let browser; test.before(async () => { browser = await launch(); });
test.after(async () => { await browser?.close(); });

test('browser: a page on another site cannot change anything: simple cross-site posts are refused by the server and credentialed requests are blocked by the browser (PRO-B9-SEC-004)', { timeout: 90000 }, async (x) => {
  if (!browser) return x.skip('no Chromium available');
  const t = await e2eBoot({}); x.after(t.close); const jwt = t.jwt('adm1', 'admin', { amr: ['mfa'] });
  const evil = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(`<!doctype html><title>evil</title><body><script>
    window.results = {};
    const target = ${JSON.stringify(t.base)};
    const body = JSON.stringify({ level: 'exam', scopeRef: 'EX1', changeNote: 'forged', settings: {} });
    (async () => {
      try { await fetch(target + '/v1/policies', { method: 'PUT', mode: 'no-cors', credentials: 'include', headers: { 'content-type': 'text/plain' }, body }); window.results.simple = 'sent'; } catch (e) { window.results.simple = 'blocked: ' + e.message; }
      try { await fetch(target + '/v1/policies', { method: 'PUT', headers: { 'content-type': 'application/json', authorization: 'Bearer ${jwt}' }, body }); window.results.credentialed = 'sent'; } catch (e) { window.results.credentialed = 'blocked'; }
      const f = document.createElement('form'); f.method = 'POST'; f.action = target + '/v1/b9/ops/db-recovery/drill'; f.enctype = 'text/plain'; const i = document.createElement('input'); i.name = body; i.value = ''; f.append(i); document.body.append(f); window.results.formDone = true; setTimeout(() => f.submit(), 1500);
    })();
  </script></body>`); });
  await new Promise((r) => evil.listen(0, '127.0.0.1', r)); x.after(() => evil.close()); const evilBase = `http://127.0.0.1:${evil.address().port}`;
  const ctx = await browser.newContext({ userAgent: UA }); x.after(() => ctx.close()); const page = await ctx.newPage(); await page.goto(evilBase);
  await until(async () => (await page.evaluate(() => window.results?.credentialed)) !== undefined, { timeout: 20000, label: 'attack finished' });
  const results = await page.evaluate(() => window.results); assert.match(results.simple, /blocked/, 'a non-simple PUT needs a preflight, which the server refuses'); assert.equal(results.credentialed, 'blocked', 'the browser blocks a credentialed cross-origin call because the server does not allow this origin');
  await page.waitForURL((u) => u.href.startsWith(t.base), { timeout: 15000 }); assert.match(await page.textContent('body'), /csrf|unsupported_media_type|not allowed/i, 'the form post lands on a refusal');
  await until(async () => (await t.db.query('SELECT COUNT(*) AS n FROM b9_csrf_refusals')).rows[0].n >= 1, { timeout: 15000, label: 'refusals logged' });
  const reasons = (await t.db.query('SELECT reason FROM b9_csrf_refusals')).rows.map((r) => r.reason); assert.ok(reasons.includes('csrf_content_type') || reasons.includes('csrf_origin'), JSON.stringify(reasons));
  const pol = await t.api('GET', '/v1/policies?level=exam&scopeRef=EX1', { token: jwt }); assert.ok(!JSON.stringify(pol.body).includes('forged'), 'no forged change reached the policy');
  assert.equal(Number((await t.db.query("SELECT COUNT(*) AS n FROM proctoring_audit_logs WHERE action='db.recovery_drill'")).rows[0].n), 0, 'the forged form post did not run the drill');
});
