import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { PERMISSIONS } from '../security/PRO-SEC-001.rbac.js';
import { need, one, nowIso } from './_util.js';
import { pj, j } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B7-QA-005', key: 'b7AuthzRegression', name: 'Authorization Regression Baseline', status: 'built' },
  (ctx) => ({
    /** The authorization surface as data: every route with its auth mode and permission, plus every role's permission list. */
    snapshot() { const routes = (ctx.routes || []).map((r) => `${r.method} ${r.path}|${r.auth}|${r.perm || ''}`).sort(); const roles = Object.fromEntries(Object.entries(PERMISSIONS).map(([k, v]) => [k, [...v].sort()])); return { routes, roles }; },
    hash(s) { return crypto.createHash('sha256').update(JSON.stringify(s)).digest('hex'); },
    /** Records the current surface as the approved baseline. A reviewer approves it after reading the diff. */
    async approve(principal) { need(ctx, principal, 'qa.verify'); const s = this.snapshot(); const h = this.hash(s); await ctx.db.query('INSERT INTO b7_authz_baselines (id,matrix_hash,matrix,created_by,at) VALUES ($1,$2,$3,$4,$5)', [`bl:${h.slice(0, 16)}:${ctx.clock.now()}`, h, j(s), principal.userRef, nowIso(ctx)]); return { hash: h, routes: s.routes.length }; },
    /** What changed since the approved baseline. Loosened access (a role gained a permission, a route lost its permission or became public) is "widened" and needs explicit sign-off; the rest is informational. */
    async compare(principal) {
      need(ctx, principal, 'qa.verify'); const b = await one(ctx, 'SELECT * FROM b7_authz_baselines ORDER BY at DESC, id DESC LIMIT 1'); if (!b) return { baseline: null, note: 'no baseline approved yet' }; const old = pj(b.matrix, {}); const now = this.snapshot(); const oldR = new Map(old.routes.map((x) => [x.split('|')[0], x])), nowR = new Map(now.routes.map((x) => [x.split('|')[0], x]));
      const widened = [], changed = [], added = [], removed = []; for (const [k, v] of nowR) { if (!oldR.has(k)) { added.push(v); if (/\|public\|/.test(v)) widened.push({ route: k, why: 'new public route' }); continue; } if (oldR.get(k) !== v) { changed.push({ route: k, from: oldR.get(k), to: v }); const [, oa, op] = oldR.get(k).split('|'), [, na, np] = v.split('|'); if ((op && !np) || (oa !== 'public' && na === 'public')) widened.push({ route: k, why: 'permission removed or route made public' }); } } for (const k of oldR.keys()) if (!nowR.has(k)) removed.push(k);
      const roleChanges = []; for (const [r, perms] of Object.entries(now.roles)) { const prev = new Set(old.roles?.[r] || []); const gained = perms.filter((p) => !prev.has(p)); const lost = [...prev].filter((p) => !perms.includes(p)); if (gained.length || lost.length) roleChanges.push({ role: r, gained, lost }); if (gained.length) widened.push({ role: r, why: `gained ${gained.join(', ')}` }); }
      return { baselineAt: b.at, identical: this.hash(now) === b.matrix_hash, widened, changed, added, removed, roleChanges, needsSignOff: widened.length > 0 };
    },
  }),
);
