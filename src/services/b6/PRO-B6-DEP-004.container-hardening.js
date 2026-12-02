import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { projectRoot, recordRun } from './_util.js';

export const RULES = [
  { id: 'unpinned_base', sev: 'high', test: (L) => L.some((l) => /^FROM\s+\S+(:latest)?\s*$/i.test(l) && !/:\d/.test(l) && !/@sha256:/.test(l)), why: 'base image has no version tag' },
  { id: 'runs_as_root', sev: 'high', test: (L) => !L.some((l) => /^USER\s+(?!root\b)\S+/i.test(l)), why: 'no non-root USER instruction' },
  { id: 'no_healthcheck', sev: 'medium', test: (L) => !L.some((l) => /^HEALTHCHECK\s+(?!NONE)/i.test(l)), why: 'no HEALTHCHECK' },
  { id: 'install_errors_ignored', sev: 'high', test: (L) => L.some((l) => /\|\|\s*true/.test(l)), why: 'a build step ignores failure with "|| true"' },
  { id: 'copy_everything', sev: 'medium', test: (L) => L.some((l) => /^(COPY|ADD)\s+(--\S+\s+)*\.\s+\.?\/?\S*\s*$/i.test(l)), why: 'copies the whole build context (including .env, tests, keys)' },
  { id: 'remote_add', sev: 'high', test: (L) => L.some((l) => /^ADD\s+https?:/i.test(l)), why: 'ADD from a URL' },
  { id: 'curl_pipe_shell', sev: 'high', test: (L) => L.some((l) => /(curl|wget)[^|]*\|\s*(sh|bash)/.test(l)), why: 'downloads and executes a script' },
  { id: 'secrets_in_env', sev: 'high', test: (L) => L.some((l) => /^(ENV|ARG)\s+\S*(SECRET|PASSWORD|TOKEN|KEY)\S*\s*=?\s*\S+/i.test(l) && !/_FILE\b/.test(l)), why: 'a secret is baked into an ENV/ARG' },
  { id: 'dev_dependencies', sev: 'low', test: (L) => L.some((l) => /npm (install|i)\b/.test(l)) && !L.some((l) => /--omit=dev|--production|npm ci/.test(l)), why: 'dev dependencies are installed in the image' },
  { id: 'install_scripts_allowed', sev: 'medium', test: (L) => L.some((l) => /npm (install|i|ci)\b/.test(l)) && !L.some((l) => /--ignore-scripts/.test(l)), why: 'package install scripts run during the build' },
];

export default defineService(
  { code: 'PRO-B6-DEP-004', key: 'b6ContainerHardening', name: 'Container Security Hardening Check', status: 'built' },
  (ctx) => ({
    lint(text) { const L = String(text).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')); return RULES.filter((r) => r.test(L)).map((r) => ({ rule: r.id, severity: r.sev, why: r.why })); },
    async check({ root = projectRoot(), file = 'deploy/Dockerfile' } = {}) { const p = path.join(root, file); if (!fs.existsSync(p)) return { ok: true, applicable: false, note: 'No Dockerfile; containers are not used.', findings: [] }; const findings = this.lint(fs.readFileSync(p, 'utf8')); await recordRun(ctx, 'container_hardening', findings.map((f) => ({ kind: f.rule, detail: f.why })), 'system'); return { ok: !findings.some((f) => f.severity === 'high'), applicable: true, findings }; },
  }),
);
