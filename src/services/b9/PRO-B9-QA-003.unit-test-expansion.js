import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { badRequest, need, rows, one, put, nowIso, audit, pj } from './_b9.js';
import { parseLcov, totals, byArea, weakest, gate, makeBaseline, DEFAULT_FLOORS } from '../../lib/coverage.js';

const CODE = /PRO-(?:B[56789]-)?[A-Z0-9]+-\d{3}/g;
const MAX_LCOV = 8 * 1024 * 1024;

export default defineService(
  { code: 'PRO-B9-QA-003', key: 'b9UnitCoverage', name: 'Unit-Test Coverage and Expansion', status: 'built',
    limitations: 'Coverage is measured by Node’s built-in coverage of the real test run, so it counts what the tests execute, not whether they check the right things; a line can be covered by a test that asserts nothing about it. The gate holds the line (no overall or per-file regression against docs/coverage-baseline.json, and the floors) but cannot make anyone write a good test. Browser code in public/ is not measured here: it is exercised only by the Chromium tests.' },
  (ctx) => {
    const root = () => ctx.config.projectRoot || process.cwd();
    const baselineFile = () => path.join(root(), 'docs', 'coverage-baseline.json');
    const readBaseline = () => { try { return JSON.parse(fs.readFileSync(baselineFile(), 'utf8')); } catch { return null; } };
    const floors = () => ({ ...DEFAULT_FLOORS, ...(ctx.config.coverageFloors || {}) });
    const report = (files) => { const t = totals(files); const g = gate(files, readBaseline(), { floors: floors() }); return { totals: { files: t.files, linesPct: t.linesPct, branchesPct: t.branchesPct, functionsPct: t.functionsPct }, areas: byArea(files).slice(0, 25), weakest: weakest(files, 20), gate: { ok: g.ok, problems: g.problems.slice(0, 30), floors: floors(), baseline: !!readBaseline() } }; };
    return {
      parseLcov, report,
      /** Takes the lcov text of a test run, stores the summary and says whether the gate passes. */
      async ingest(p, { lcov, source = 'upload' } = {}) {
        need(ctx, p, 'qa.run'); if (typeof lcov !== 'string' || lcov.length < 20) throw badRequest('lcov text required', null, 'lcov_required'); if (lcov.length > MAX_LCOV) throw badRequest('lcov is larger than 8 MB', null, 'lcov_too_large');
        const files = parseLcov(lcov); if (!files.length) throw badRequest('No coverage records found in that file', null, 'lcov_empty'); const rep = report(files);
        const id = await put(ctx, 'b9_coverage_runs', { source: String(source).slice(0, 40), lines_pct: rep.totals.linesPct, branches_pct: rep.totals.branchesPct, funcs_pct: rep.totals.functionsPct, files: rep.totals.files, report: rep, gate_ok: rep.gate.ok ? 1 : 0, actor: p.userRef, at: nowIso(ctx) });
        await audit(ctx, p, 'qa.coverage_ingest', 'coverage_run', id, { lines: rep.totals.linesPct, branches: rep.totals.branchesPct, gate: rep.gate.ok }); return { id, ...rep };
      },
      async latest(p) { need(ctx, p, 'qa.run', 'ops.manage'); const r = await one(ctx, 'SELECT * FROM b9_coverage_runs ORDER BY at DESC'); if (!r) return { run: null, message: 'No coverage run has been recorded. Run `npm run test:coverage` and upload the result.' }; return { run: { id: r.id, at: r.at, source: r.source, actor: r.actor }, ...pj(r.report, {}) }; },
      async history(p) { need(ctx, p, 'qa.run', 'ops.manage'); return { items: (await rows(ctx, 'SELECT id,at,source,lines_pct,branches_pct,funcs_pct,files,gate_ok FROM b9_coverage_runs ORDER BY at DESC LIMIT 50')).map((r) => ({ id: r.id, at: r.at, source: r.source, linesPct: Number(r.lines_pct), branchesPct: Number(r.branches_pct), functionsPct: Number(r.funcs_pct), files: r.files, gateOk: !!Number(r.gate_ok) })) }; },
      /** Which services have a test that names them, and which tests are real unit tests (they build their own stub context and need no server). */
      async inventory(p) {
        need(ctx, p, 'qa.run', 'ops.manage'); const dir = path.join(root(), 'tests'); let names = []; try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')); } catch { return { available: false, note: 'The tests folder is not present on this server.' }; }
        const cited = new Map(); const unit = []; let tests = 0;
        for (const n of names) { const text = fs.readFileSync(path.join(dir, n), 'utf8'); const k = (text.match(/^test\(/gm) || []).length; tests += k; const codes = new Set(text.match(CODE) || []); for (const c of codes) cited.set(c, (cited.get(c) || 0) + 1); if (/^unit-/.test(n) && !/\bboot\(/.test(text.replace(/from '\.\/helpers\.js'/g, ''))) unit.push({ file: n, tests: k, features: codes.size }); }
        const all = (ctx.registry || []).map((m) => m.code); const untested = all.filter((c) => !cited.has(c));
        return { available: true, testFiles: names.length, tests, pureUnitFiles: unit, pureUnitTests: unit.reduce((a, u) => a + u.tests, 0), featuresCited: cited.size, servicesWithoutATest: untested.slice(0, 50), servicesWithoutATestCount: untested.length };
      },
      /** For the maintainers: write a new baseline from an lcov run. Never called by the server on its own. */
      makeBaselineFrom(lcov) { return makeBaseline(parseLcov(lcov)); },
    };
  },
);
