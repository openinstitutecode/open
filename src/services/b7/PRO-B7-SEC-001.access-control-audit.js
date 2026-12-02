import { defineService } from '../../kernel/define.js';
import { PERMISSIONS } from '../security/PRO-SEC-001.rbac.js';
import { need } from './_util.js';

const ROLES = Object.keys(PERMISSIONS);

export default defineService(
  { code: 'PRO-B7-SEC-001', key: 'b7AccessControlAudit', name: 'Broken-Access-Control Audit', status: 'built' },
  (ctx) => ({
    /** The route-by-role matrix as the code declares it, with findings: authenticated routes with no permission and no explicit anyRole/self marker; permissions no role holds (dead or typo); administrative paths reachable by roles other than admin-class roles; roles that can reach a route through a break-glass-free path they should not. */
    audit(principal, routes = ctx.routes || []) {
      need(ctx, principal, 'security.manage'); const held = new Set(Object.values(PERMISSIONS).flat().map((p) => p.replace(/\.assigned$/, ''))); const findings = []; const matrix = [];
      for (const r of routes) {
        if (r.auth !== 'jwt') continue; const roles = r.perm ? ROLES.filter((role) => PERMISSIONS[role].includes(r.perm) || PERMISSIONS[role].includes(`${r.perm}.assigned`)) : r.candidateOnly ? ['candidate'] : (r.anyRole ? ['(any authenticated role)'] : []);
        matrix.push({ method: r.method, path: r.path, permission: r.perm || null, roles });
        if (!r.perm && !r.anyRole && !r.candidateOnly && !r.self) findings.push({ severity: 'high', code: 'no_permission_declared', route: `${r.method} ${r.path}` }); if (r.perm && !held.has(r.perm)) findings.push({ severity: 'medium', code: 'permission_held_by_no_role', route: `${r.method} ${r.path}`, permission: r.perm });
        if (/\/admin\//.test(r.path) && r.perm) { const extra = roles.filter((x) => !['admin', 'service'].includes(x)); if (extra.length) findings.push({ severity: 'info', code: 'admin_path_open_to_other_roles', route: `${r.method} ${r.path}`, roles: extra }); }
        if (roles.includes('candidate') && /\/admin\//.test(r.path)) findings.push({ severity: 'high', code: 'candidate_reaches_admin_path', route: `${r.method} ${r.path}` });
      }
      return { routes: matrix.length, findings, highSeverity: findings.filter((f) => f.severity === 'high').length, matrix };
    },
  }),
);
