import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { defineService } from '../../kernel/define.js';
import { need, projectRoot, recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B6-QA-019', key: 'b6QaBrowserWorkflow', name: 'Browser Workflow Test Runner', status: 'blackbox',
    limitations: 'The runner (discovery of tests/e2e specs, Playwright availability check, execution, parsing, recording) is tested. The specs themselves, and therefore the candidate and invigilator workflows in a real browser, were NOT executed: this environment has no browser and Playwright is not installed.' },
  (ctx) => ({
    /** Is a browser test run possible on this machine, and why not if it is not. */
    async available(root = projectRoot()) {
      const why = []; let pw = false; try { await import('playwright'); pw = true; } catch { why.push('the playwright package is not installed (npm install -D playwright && npx playwright install chromium)'); }
      const dir = path.join(root, 'tests', 'e2e'); const specs = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.(spec|test)\.m?js$/.test(f)) : []; if (!specs.length) why.push('no specs found in tests/e2e'); return { ok: pw && specs.length > 0, playwright: pw, specs, why };
    },
    /** Runs the specs against a deployment and records the outcome; when a browser is not available it says so and records nothing as passed. */
    async run(principal, { baseUrl, root = projectRoot(), timeoutMs = 600000 } = {}) {
      need(ctx, principal, 'qa.verify'); const a = await this.available(root); if (!a.ok) { await recordRun(ctx, 'qa.browser_workflow', [{ kind: 'not_run', detail: a.why.join('; ') }], principal.userRef); return { ran: false, ok: null, reason: a.why }; }
      const out = await new Promise((resolve) => { const p = spawn('node', ['--test', path.join(root, 'tests', 'e2e')], { cwd: root, env: { ...process.env, E2E_BASE_URL: baseUrl || '' }, stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { o += d; }); const t = setTimeout(() => p.kill('SIGKILL'), timeoutMs); p.on('close', (code) => { clearTimeout(t); resolve({ code, out: o.slice(-6000) }); }); });
      const cls = ctx.svc.b6QaFailureClassification.classifyRun(out.out); await recordRun(ctx, 'qa.browser_workflow', cls.mustFix.map((f) => ({ kind: 'e2e_failure', detail: f.test })), principal.userRef); return { ran: true, ok: out.code === 0, classification: cls };
    },
  }),
);
