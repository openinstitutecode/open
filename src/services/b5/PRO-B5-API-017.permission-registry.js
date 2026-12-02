import { defineService } from '../../kernel/define.js';
import { sha256, stable } from '../../kernel/util.js';
import { PERMISSIONS } from '../security/PRO-SEC-001.rbac.js';

export default defineService(
  { code: 'PRO-B5-API-017', key: 'b5PermissionRegistry', name: 'API Permission Registry', status: 'built' },
  () => ({
    /** Maps every route to its authorization requirement and the roles that hold it; `problems` lists protected routes with no requirement or an unknown permission. */
    build(routes) {
      const all = new Set(Object.values(PERMISSIONS).flat().flatMap((p) => [p, p.replace(/\.assigned$/, '')]));
      const problems = []; const entries = routes.map((r) => {
        const key = `${r.method} ${r.path}`; let requirement;
        if (r.auth === 'public') requirement = 'none (public)'; else if (r.auth === 'jwt') requirement = r.perm ? `permission:${r.perm}` : r.self ? 'self (candidate role)' : r.anyRole ? 'any authenticated role' : null;
        else if (r.auth === 'session') requirement = r.action ? `session-token action:${r.action}` : null; else requirement = r.auth;
        if (!requirement) problems.push({ route: key, problem: 'no authorization requirement declared' });
        if (r.perm && !all.has(r.perm)) problems.push({ route: key, problem: `permission ${r.perm} is held by no role` });
        const roles = r.perm ? Object.entries(PERMISSIONS).filter(([, ps]) => ps.includes(r.perm) || ps.includes(r.perm + '.assigned')).map(([role]) => role) : [];
        return { route: key, auth: r.auth, requirement, roles, mfaRequired: r.auth === 'jwt' && !r.mfaExempt };
      });
      return { total: entries.length, problems, hash: sha256(stable(entries)), entries };
    },
  }),
);
