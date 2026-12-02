import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { projectRoot, recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B6-UX-019', key: 'b6RouteConsistency', name: 'Route-Permission Consistency', status: 'built' },
  (ctx) => ({
    /** API paths the consoles call, found in their source: "/v1/..." string literals with :params normalised. */
    clientCalls(root = projectRoot()) {
      const calls = new Map(); const dir = path.join(root, 'public'); const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|html)$/.test(e.name)) for (const m of fs.readFileSync(p, 'utf8').replace(/(?<=[A-Za-z0-9_\-}])\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '').replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, ':p').matchAll(/['"`](\/v1\/[A-Za-z0-9_\-/:.]+)/g)) { const norm = m[1].replace(/\/+$/, ''); (calls.get(norm) || calls.set(norm, new Set()).get(norm)).add(path.relative(root, p)); } } }; if (fs.existsSync(dir)) walk(dir); return calls;
    },
    /** Compares what each console calls against the live route table: unknown paths (typos, removed routes) and consoles calling routes their audience cannot use. */
    async check({ root } = {}) {
      const routes = ctx.routes || []; const calls = this.clientCalls(root); const findings = [];
      const match = (p) => routes.filter((r) => new RegExp('^' + r.path.replace(/:[A-Za-z]+/g, '[^/]+') + '$').test(p.replace(/:p/g, 'x')));
      const AUDIENCE = { 'candidate.js': ['candidate'], 'invigilator.js': ['invigilator', 'exam_officer', 'admin'], 'admin.js': ['admin', 'exam_officer', 'registrar'], 'pair.js': ['candidate'] };
      for (const [p, files] of calls) { const hits = match(p.split('?')[0]); const isBasePrefix = !hits.length && routes.some((r) => new RegExp('^' + p.replace(/:p/g, '[^/]+') + '(/|$)').test(r.path.replace(/:[A-Za-z]+/g, 'x'))); /* a helper such as base(sid) that other code appends a segment to, or a segment chosen at run time (`${sid}/${what}`) */ if (isBasePrefix) continue; if (!hits.length) { findings.push({ kind: 'unknown_route', path: p, files: [...files] }); continue; }
        for (const f of files) { const roles = AUDIENCE[path.basename(f)]; if (!roles) continue; for (const r of hits) if (r.perm && !roles.some((role) => ctx.svc.rbac.hasPermission({ roles: [role] }, r.perm) || ctx.svc.rbac.hasPermission({ roles: [role] }, r.perm + '.assigned')) && !r.anyRole) findings.push({ kind: 'audience_cannot_use_route', path: p, file: f, requires: r.perm }); } }
      await recordRun(ctx, 'route_permission_consistency', findings.map((f) => ({ kind: f.kind, detail: `${f.path}` })), 'system'); return { ok: findings.length === 0, clientPaths: calls.size, findings };
    },
  }),
);
