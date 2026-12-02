import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { adm } from './b8-helpers.js';
import { boot } from './helpers.js';
import { UNITS, areaOf } from '../src/lib/service-manifest.js';

const tmp = (x, files) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'k1d-')); x.after(() => fs.rmSync(d, { recursive: true, force: true })); for (const [n, t] of Object.entries(files)) fs.writeFileSync(path.join(d, n), t); return d; };

test('K1d: G1 pages are exempt from the per-file loading and announcement audits ONLY when the shared API layer really provides them', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc;
  const page = "api.get('/x').then(show)";
  const bare = tmp(x, { 'g1-page.js': page });
  assert.equal(S.b8UxLoading.audit(adm, { dir: bare }).findings.length, 1);
  assert.equal((await S.b8UxAnnouncements.audit(adm, { dir: bare })).findings.length, 1);
  const withLayer = tmp(x, {
    'g1-page.js': page,
    'g1-core.js': "store.update('inflight', (n) => n + 1); bus.emit('api:error', err);",
    'g1-shell.js': "store.on('inflight', f); bus.on('api:error', (e) => { announce(e.message); }); const o = { afterRender: () => announce(document.title) };",
  });
  assert.deepEqual(S.b8UxLoading.audit(adm, { dir: withLayer }).findings, []);
  assert.deepEqual((await S.b8UxAnnouncements.audit(adm, { dir: withLayer })).findings, []);
  // a non-G1 page is still judged on its own
  const other = tmp(x, { 'g1-core.js': "store.update('inflight', f); bus.emit('api:error', e);", 'g1-shell.js': "store.on('inflight', f);", 'legacy.js': page });
  assert.equal(S.b8UxLoading.audit(adm, { dir: other }).findings.length, 1);
});

test('K1d: every shipped feature area belongs to a unit (B9-REG was unclaimed)', () => {
  const claimed = new Set(UNITS.flatMap((u) => u.areas));
  assert.ok(claimed.has('B9-REG'));
  assert.equal(areaOf('PRO-B9-REG-001'), 'B9-REG');
});
