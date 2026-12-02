import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-011', key: 'b8AdmOrigins', name: "Trusted-Origin Management", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    async add(p, { origin, purpose, days = 365 }) {
      need(ctx, p, 'config.manage', 'security.manage'); const v = ctx.svc.b8UxValidation.assert('origin', { origin, purpose }); if (!Number.isInteger(days) || days < 1 || days > 730) throw badRequest('days must be 1 to 730'); const o = v.origin.replace(/\/$/, ''); if (await one(ctx, "SELECT id FROM b8_trusted_origins WHERE origin=$1 AND status='active'", [o])) throw conflict('That origin is already trusted', 'origin_exists');
      await ctx.db.query('DELETE FROM b8_trusted_origins WHERE origin=$1 AND status=$2', [o, 'revoked']); const id = await put(ctx, 'b8_trusted_origins', { origin: o, purpose: v.purpose, status: 'active', added_by: p.userRef, added_at: nowIso(ctx), expires_at: iso(ctx.clock.now() + days * DAY) }); await audit(ctx, p, 'origin.add', 'origin', o, { purpose: v.purpose }); return { id, origin: o };
    },
    async list(p) { need(ctx, p, 'config.manage', 'security.manage', 'admin.console'); const now = ctx.clock.now(); return (await rows(ctx, 'SELECT id,origin,purpose,status,added_by,added_at,expires_at FROM b8_trusted_origins ORDER BY added_at DESC')).map((r) => ({ ...r, expired: r.status === 'active' && ms(r.expires_at) < now, expiresInDays: Math.round((ms(r.expires_at) - now) / DAY) })); },
    async revoke(p, id) { need(ctx, p, 'config.manage', 'security.manage'); const r = await ctx.db.query("UPDATE b8_trusted_origins SET status='revoked', revoked_at=$1 WHERE id=$2 AND status='active'", [nowIso(ctx), id]); if (!r.rowCount) throw notFound('No active origin with that id'); await audit(ctx, p, 'origin.revoke', 'origin', id, {}); return { id, status: 'revoked' }; },
    /** The decision other code can ask: exact origin match, active, not expired. No wildcards. */
    async isTrusted(origin) { const r = await one(ctx, "SELECT expires_at FROM b8_trusted_origins WHERE origin=$1 AND status='active'", [String(origin || '').replace(/\/$/, '')]); return !!r && ms(r.expires_at) > ctx.clock.now(); },
  }),
);
