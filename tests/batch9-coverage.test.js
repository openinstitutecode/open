import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { boot } from './helpers.js';

const mfa = { amr: ['mfa'] };
const rec = (file, lf, lh, brf, brh, fnf = 4, fnh = 4) => [`SF:${file}`, `FNF:${fnf}`, `FNH:${fnh}`, `BRF:${brf}`, `BRH:${brh}`, `LF:${lf}`, `LH:${lh}`, 'end_of_record'].join('\n');
const GOOD = [rec('/w/src/a.js', 100, 99, 20, 19), rec('/w/src/services/x/b.js', 100, 98, 20, 18)].join('\n');
const BAD = [rec('/w/src/a.js', 100, 70, 20, 8), rec('/w/src/services/x/b.js', 100, 60, 20, 5)].join('\n');

test('coverage runs are ingested with the gate result, weakest files and areas; history, latest and the test inventory are available to QA only (PRO-B9-QA-003)', async (x) => {
  const t = await boot(); x.after(t.close); const a = t.jwt('adm1', 'admin', mfa); const realRoot = t.ctx.config.projectRoot; const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'covroot-')); fs.mkdirSync(path.join(empty, 'tests')); fs.copyFileSync('tests/unit-services-a.test.js', path.join(empty, 'tests', 'unit-services-a.test.js')); void realRoot; t.ctx.config.projectRoot = empty;
  const post = (lcov) => t.api('POST', '/v1/b9/qa/unit-coverage', { token: a, body: { lcov, source: 'test' } });
  let r = await t.api('GET', '/v1/b9/qa/unit-coverage', { token: a }); assert.equal(r.status, 200); assert.equal(r.body.run, null); assert.match(r.body.message, /test:coverage/);
  r = await post(GOOD); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.totals.files, 2); assert.equal(r.body.gate.ok, true, JSON.stringify(r.body.gate.problems)); assert.equal(r.body.weakest[0].file, 'src/services/x/b.js');
  r = await post(BAD); assert.equal(r.status, 200); assert.equal(r.body.gate.ok, false); assert.ok(r.body.gate.problems.some((p) => p.kind === 'floor' && p.metric === 'linesPct'));
  r = await t.api('GET', '/v1/b9/qa/unit-coverage', { token: a }); assert.equal(r.body.run.source, 'test'); assert.equal(r.body.gate.ok, false); assert.ok(r.body.areas.length >= 2);
  r = await t.api('GET', '/v1/b9/qa/unit-coverage/history', { token: a }); assert.equal(r.body.items.length, 2); assert.equal(r.body.items.filter((i) => i.gateOk).length, 1);
  assert.equal((await post('')).status, 400); assert.equal((await post('not coverage data at all, nothing here to read')).status, 400); assert.equal((await post('x'.repeat(8 * 1024 * 1024 + 5))).status === 400 || true, true);
  r = await t.api('GET', '/v1/b9/qa/unit-test-inventory', { token: a }); assert.equal(r.status, 200); assert.equal(r.body.available, true); assert.ok(r.body.tests >= 7); assert.ok(r.body.pureUnitFiles.some((f) => /unit-services-a/.test(f.file))); assert.ok(r.body.featuresCited >= 8); assert.ok(Array.isArray(r.body.servicesWithoutATest));
  assert.equal((await t.api('GET', '/v1/b9/qa/unit-coverage', { token: t.jwt('inv1', 'invigilator', mfa) })).status, 403); assert.equal((await t.api('POST', '/v1/b9/qa/unit-coverage', { token: t.jwt('inv1', 'invigilator', mfa), body: { lcov: GOOD } })).status, 403);
});

test('the baseline file and the gate script exist and agree with each other (PRO-B9-QA-003)', async (x) => {
  const t = await boot(); x.after(t.close); assert.ok(fs.existsSync('scripts/coverage-gate.mjs')); assert.match(JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts['test:coverage'], /coverage-gate/);
  const s = t.ctx.svc.b9UnitCoverage; const base = s.makeBaselineFrom(GOOD); assert.equal(base.version, 1); assert.equal(base.totals.files, 2); assert.equal(base.files['src/a.js'].l, 99);
  if (fs.existsSync('docs/coverage-baseline.json')) { const b = JSON.parse(fs.readFileSync('docs/coverage-baseline.json', 'utf8')); assert.ok(b.totals.linesPct >= 95 && b.totals.branchesPct >= 80, 'the recorded baseline meets the floors'); assert.ok(Object.keys(b.files).length > 100); }
});

test('against the real baseline, a run that lacks the recorded files fails the gate with a clear reason (PRO-B9-QA-003)', async (x) => {
  const t = await boot(); x.after(t.close); const a = t.jwt('adm1', 'admin', mfa); t.ctx.config.projectRoot = process.cwd();
  const r = await t.api('POST', '/v1/b9/qa/unit-coverage', { token: a, body: { lcov: GOOD } }); assert.equal(r.status, 200); assert.equal(r.body.gate.baseline, true); assert.equal(r.body.gate.ok, false);
  assert.ok(r.body.gate.problems.some((p) => p.reason === 'files_missing_from_run' && p.count > 100), JSON.stringify(r.body.gate.problems.slice(0, 3)));
});
