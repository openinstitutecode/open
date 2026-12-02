import { defineService } from '../../kernel/define.js';
import { need } from './_util.js';

const OBJECT_PARAMS = { id: 'object', sessionId: 'session', incidentId: 'incident', evidenceId: 'evidence', examId: 'exam', ticketId: 'ticket', userRef: 'user' };
const SCOPE_EVIDENCE = [/loadSession\(/, /rbac\.authorize\(/, /authorizeCandidate\(/, /\.inst\b/, /principal\.inst/, /sess2\(/, /sess\(/, /x\.principal/, /x\.claims/];

export default defineService(
  { code: 'PRO-B7-AUT-009', key: 'b7ObjectAuthzAudit', name: 'Object-Level Authorization Audit', status: 'built' },
  (ctx) => ({
    /** Lists every route that addresses an object by an id in the path and classifies how its handler proves the caller may touch that object. "unproven" means the handler text shows no loader, authorize call or principal use: a person must read it. This is a reading aid, not a proof of safety. */
    audit(principal, routes = ctx.routes || []) {
      need(ctx, principal, 'security.manage'); const out = [];
      for (const r of routes) { const params = [...r.path.matchAll(/:([A-Za-z]+)/g)].map((m) => m[1]); const objs = params.filter((p) => OBJECT_PARAMS[p]); if (!objs.length || r.auth === 'public') continue; const src = r.handler.toString(); const hits = SCOPE_EVIDENCE.filter((re) => re.test(src)).length;
        out.push({ method: r.method, path: r.path, objects: objs.map((p) => OBJECT_PARAMS[p]), auth: r.auth, permission: r.perm || null, evidence: hits ? 'handler_uses_scoped_loader_or_principal' : r.perm ? 'permission_only' : 'unproven' }); }
      const by = out.reduce((a, x) => ({ ...a, [x.evidence]: (a[x.evidence] || 0) + 1 }), {}); return { routes: out.length, summary: by, unproven: out.filter((x) => x.evidence === 'unproven'), permissionOnly: out.filter((x) => x.evidence === 'permission_only').length };
    },
  }),
);
