import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, notFound } from '../../kernel/errors.js';
import { iso, j, pj, uuid } from '../../kernel/util.js';
import { auditAs, clean, need } from './_util.js';

export const EFFECTS = ['read_only', 'no_new_sessions', 'live_monitoring_unavailable', 'uploads_paused', 'notifications_delayed', 'full_outage'];

export default defineService(
  { code: 'PRO-B6-OPS-007', key: 'b6Maintenance', name: 'Operational Maintenance Records', status: 'built' },
  (ctx) => ({
    async schedule(principal, { title, kind = 'planned', startsAt, endsAt, effects }) {
      need(ctx, principal, 'notices.manage'); const a = Date.parse(startsAt), b = Date.parse(endsAt); if (!title || Number.isNaN(a) || Number.isNaN(b) || b <= a) throw badRequest('title, startsAt and a later endsAt are required'); if (b - a > 7 * 86400000) throw badRequest('a maintenance window cannot exceed seven days');
      if (!Array.isArray(effects) || !effects.length || effects.some((e) => !EFFECTS.includes(e))) throw badRequest(`effects must be a non-empty subset of ${EFFECTS.join(', ')}`); if (kind === 'planned' && a < ctx.clock.now() + 3600000) throw badRequest('planned maintenance must be scheduled at least an hour ahead; use kind "emergency" otherwise');
      const clash = await this.during(a, b); if (clash.some((m) => m.effects.includes('full_outage')) && effects.includes('full_outage')) throw conflict('another full-outage window overlaps', 'window_overlap'); const id = uuid();
      await ctx.db.query("INSERT INTO b6_maintenance (id,title,kind,starts_at,ends_at,effects,status,created_by,created_at) VALUES ($1,$2,$3,$4,$5,$6,'scheduled',$7,$8)", [id, clean(title, 120), kind, iso(a), iso(b), j(effects), principal.userRef, iso(ctx.clock.now())]); await auditAs(ctx, principal, 'maintenance.schedule', 'maintenance', id, { effects }); return { id };
    },
    async during(fromMs, toMs) { return (await ctx.db.query("SELECT * FROM b6_maintenance WHERE status IN ('scheduled','active') AND starts_at < $2 AND ends_at > $1", [iso(fromMs), iso(toMs)])).rows.map((r) => ({ ...r, effects: pj(r.effects, []) })); },
    /** Windows whose time has come become active, windows past their end are completed; called by the scheduler and before every status read. */
    async advance() { const now = iso(ctx.clock.now()); await ctx.db.query("UPDATE b6_maintenance SET status='active' WHERE status='scheduled' AND starts_at <= $1 AND ends_at > $1", [now]); await ctx.db.query("UPDATE b6_maintenance SET status='completed' WHERE status IN ('scheduled','active') AND ends_at <= $1", [now]); },
    async complete(principal, id, note) { need(ctx, principal, 'notices.manage'); const r = await ctx.db.query("UPDATE b6_maintenance SET status='completed', completed_note=$1 WHERE id=$2 AND status IN ('scheduled','active')", [clean(note, 300), id]); if (!r.rowCount) throw notFound('open maintenance window not found'); await auditAs(ctx, principal, 'maintenance.complete', 'maintenance', id, { note: clean(note, 100) }); return { id, status: 'completed' }; },
    async cancel(principal, id) { need(ctx, principal, 'notices.manage'); const r = await ctx.db.query("UPDATE b6_maintenance SET status='cancelled' WHERE id=$1 AND status='scheduled'", [id]); if (!r.rowCount) throw conflict('only a scheduled window can be cancelled'); return { id, status: 'cancelled' }; },
    async list(limit = 100) { await this.advance(); return (await ctx.db.query('SELECT * FROM b6_maintenance ORDER BY starts_at DESC LIMIT $1', [limit])).rows.map((r) => ({ ...r, effects: pj(r.effects, []) })); },
  }),
);
