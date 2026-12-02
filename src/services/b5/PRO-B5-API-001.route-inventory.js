import { defineService } from '../../kernel/define.js';
import { sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B5-API-001', key: 'b5RouteInventory', name: 'Central Route Inventory', status: 'built' },
  () => ({
    /** Every registered route with its auth mode, requirement, the feature services its handler calls, and a hash of the handler body (so a changed handler shows up in review). */
    list(routes) {
      const seen = new Map(); const duplicates = [];
      const items = routes.map((r) => {
        const key = `${r.method} ${r.path}`; if (seen.has(key)) duplicates.push(key); seen.set(key, true);
        const src = r.handler.toString();
        return { method: r.method, path: r.path, auth: r.auth, requirement: r.perm || (r.self ? 'self' : r.anyRole ? 'any authenticated role' : r.action ? `session action:${r.action}` : r.auth), services: [...new Set([...src.matchAll(/\bS\.(\w+)\./g)].map((m) => m[1]))].sort(), handlerHash: sha256(src).slice(0, 12), binary: !!r.binary, deprecated: !!r.deprecated };
      });
      return { total: items.length, duplicates, items };
    },
  }),
);
