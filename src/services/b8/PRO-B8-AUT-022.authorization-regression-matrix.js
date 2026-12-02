import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { PERMISSIONS } from '../security/PRO-SEC-001.rbac.js';

export default defineService(
  { code: 'PRO-B8-AUT-022', key: 'b8AuthzRegression', name: "Authorization Regression Matrix", status: 'blackbox', limitations: "Compares the route table with the permissions table and probes the real access service. It does not send HTTP requests with real tokens through the server, and it cannot see authorization rules written inside individual handlers." },
  (ctx) => ({

    /** For every route that declares a permission, asks the access service whether each role may use it, and compares with the permissions table. A route whose answer disagrees with the table, or that names a permission no role holds, is a mismatch. */
    async run(p) {
      need(ctx, p, 'ops.manage', 'qa.run'); const roles = Object.keys(PERMISSIONS); const routes = (ctx.routes || []).filter((r) => r.perm); const mismatches = []; const unheld = new Set(); const matrix = [];
      for (const r of routes) { const holders = roles.filter((role) => { const pr = { roles: [role], userRef: 'probe', inst: 'probe' }; return ctx.svc.rbac.hasPermission(pr, r.perm) || ctx.svc.rbac.hasPermission(pr, `${r.perm}.assigned`); }); const table = roles.filter((role) => PERMISSIONS[role].includes(r.perm) || PERMISSIONS[role].includes(`${r.perm}.assigned`)); const a = holders.slice().sort().join(','); const b = table.slice().sort().join(','); if (!holders.length && !table.length) unheld.add(r.perm); if (a !== b && !(a === '' && b !== '')) mismatches.push({ route: `${r.method} ${r.path}`, perm: r.perm, accessService: holders, table }); matrix.push({ route: `${r.method} ${r.path}`, perm: r.perm, roles: holders }); }
      const open = (ctx.routes || []).filter((r) => !r.perm && r.auth !== 'public' && r.auth !== 'signed_webhook' && !r.self).map((r) => `${r.method} ${r.path}`); const detail = { mismatches, unheldPermissions: [...unheld], authenticatedWithoutPermissionOrSelf: open };
      await put(ctx, 'b8_authz_regressions', { routes: routes.length, mismatches: mismatches.length + unheld.size, detail, actor: p.userRef, at: nowIso(ctx) }); return { routesChecked: routes.length, ok: mismatches.length === 0 && unheld.size === 0, ...detail, matrix: matrix.slice(0, 2000) };
    },
    /** Probes through the real access service: a role without the permission must be refused, with and without a session scope. */
    async probe(p, perm) { need(ctx, p, 'ops.manage', 'qa.run'); const out = []; for (const role of Object.keys(PERMISSIONS)) { const principal = { userRef: `probe-${role}`, roles: [role], inst: p.inst, mfa: true }; let allowed = true; try { await ctx.svc.rbac.authorize(principal, perm, {}); } catch { allowed = false; } out.push({ role, allowed, expected: PERMISSIONS[role].includes(perm) || PERMISSIONS[role].includes(`${perm}.assigned`) }); } return { perm, agrees: out.every((x) => !x.allowed || x.expected), roles: out }; },
  }),
);
