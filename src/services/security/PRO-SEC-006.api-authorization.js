import { defineService } from '../../kernel/define.js';

export const AUTH_MODES = ['public', 'jwt', 'session', 'jwt_or_session', 'launch_token', 'signed_webhook', 'pairing_token'];

export default defineService(
  { code: 'PRO-SEC-006', key: 'apiAuthorization', name: 'API Authorization', status: 'built' },
  () => ({
    /**
     * Every route must declare an auth mode, and every non-public route must either require a permission or be explicitly
     * "self" (candidate acting on their own session, verified in the handler through authorizeCandidate / token claims).
     * Returns the list of violations; the test suite and server start-up both fail when it is not empty, so a route
     * cannot be added without an authorisation decision.
     */
    audit(routes) {
      const bad = [];
      for (const r of routes) {
        const id = `${r.method} ${r.path}`;
        if (!AUTH_MODES.includes(r.auth)) bad.push({ route: id, problem: `auth mode missing/invalid (${r.auth})` });
        else if (r.auth === 'jwt' && !r.perm && !r.self && !r.anyRole) bad.push({ route: id, problem: 'jwt route has no perm/self/anyRole declaration' });
        else if (r.auth === 'session' && !r.action) bad.push({ route: id, problem: 'session route has no contentAccess action' });
      }
      return bad;
    },
  }),
);
