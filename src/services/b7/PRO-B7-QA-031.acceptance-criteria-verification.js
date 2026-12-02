import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { need, rows, nowIso, projectRoot } from './_util.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B7-QA-031', key: 'b7Acceptance', name: 'Acceptance-Criteria Verification', status: 'built' },
  (ctx) => ({
    /** Ties a plain-language criterion for a feature to a test, named by a pattern that must appear in a test title. */
    async add(principal, { featureCode, criterion, testPattern }) { need(ctx, principal, 'qa.verify'); if (!/^PRO-[A-Z0-9-]+$/.test(String(featureCode)) || !criterion || String(testPattern || '').length < 6) throw badRequest('featureCode (PRO-…), criterion and a testPattern of at least 6 characters are required'); await ctx.db.query('INSERT INTO b7_acceptance (id,feature_code,criterion,test_pattern,created_by,created_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (feature_code, criterion) DO UPDATE SET test_pattern=$4', [`ac:${featureCode}:${Buffer.from(criterion).toString('base64url').slice(0, 20)}`, featureCode, String(criterion).slice(0, 300), String(testPattern).slice(0, 200), principal.userRef, nowIso(ctx)]); return { added: true }; },
    titles(dir = path.join(projectRoot(), 'tests')) { const t = []; for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.test.js'))) for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/\btest\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g)) t.push({ file: f, title: m[2] }); return t; },
    /** A criterion is "covered" when a test title contains its pattern; "passing" when the latest recorded run lists that title as passed; otherwise "uncovered" or "failing". Criteria are never marked met without a test. */
    async verify(principal, { dir } = {}) {
      need(ctx, principal, 'qa.verify'); const titles = this.titles(dir); const run = (await rows(ctx, 'SELECT passed_names,failed_names FROM b7_test_runs ORDER BY at DESC LIMIT 1'))[0]; const passed = run ? new Set(pj(run.passed_names, [])) : null; const failed = run ? new Set(pj(run.failed_names, [])) : new Set(); const out = [];
      for (const c of await rows(ctx, 'SELECT feature_code,criterion,test_pattern FROM b7_acceptance ORDER BY feature_code')) { const hits = titles.filter((t) => t.title.includes(c.test_pattern)); const status = !hits.length ? 'uncovered' : hits.some((h) => failed.has(h.title)) ? 'failing' : passed && hits.every((h) => passed.has(h.title)) ? 'passing' : 'covered_not_run'; out.push({ featureCode: c.feature_code, criterion: c.criterion, status, tests: hits.map((h) => h.title).slice(0, 3) }); }
      return { criteria: out.length, byStatus: out.reduce((a, x) => ({ ...a, [x.status]: (a[x.status] || 0) + 1 }), {}), items: out, hasRecordedRun: !!run };
    },
  }),
);
