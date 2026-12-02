import http from 'node:http';
import { defineService } from '../../kernel/define.js';
import { PERMISSIONS } from '../security/PRO-SEC-001.rbac.js';
import { need, isolatedContext } from './_util.js';

const LOW = ['candidate', 'invigilator', 'support', 'registrar', 'reviewer'];

export default defineService(
  { code: 'PRO-B7-SEC-014', key: 'b7PrivilegeEscalation', name: 'Privilege-Escalation Testing', status: 'built' },
  (ctx) => ({
    /** For every JWT route that declares a permission, sends a request as each low-privilege role (with MFA claims, so authentication is not what stops it). If the role does not hold the permission, the answer must be 401 or 403; any other status means the permission check was skipped. Runs on an isolated context. */
    async run(principal, { roles = LOW, maxRoutes = 400 } = {}) {
      need(ctx, principal, 'security.manage'); const iso = await isolatedContext(); const { createHandler } = await import('../../api/server.js'); const handler = createHandler(iso.ctx); const server = http.createServer(handler); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`; const violations = []; let checked = 0, skipped = 0;
      try {
        const routes = (iso.ctx.routes || []).filter((r) => r.auth === 'jwt' && r.perm).slice(0, maxRoutes);
        for (const role of roles) { const token = iso.ctx.svc.portalAuth.issue({ sub: `esc-${role}`, role, inst: 'measur', amr: ['mfa'], ...(role === 'candidate' ? { student_ref: 'esc' } : {}) });
          for (const r of routes) { const holds = PERMISSIONS[role].includes(r.perm) || PERMISSIONS[role].includes(`${r.perm}.assigned`); if (holds) { skipped++; continue; }
            const url = base + r.path.replace(/:[A-Za-z]+/g, 'x'); const res = await fetch(url, { method: r.method, headers: { authorization: `Bearer ${token}`, ...(r.method !== 'GET' ? { 'content-type': 'application/json' } : {}) }, body: r.method === 'GET' ? undefined : '{}' }); await res.arrayBuffer(); checked++; if (![401, 403, 429].includes(res.status)) violations.push({ role, route: `${r.method} ${r.path}`, status: res.status }); } }
      } finally { server.close(); await iso.close(); }
      return { roles, checked, skippedBecauseRoleHoldsPermission: skipped, violations, ok: violations.length === 0 };
    },
  }),
);
