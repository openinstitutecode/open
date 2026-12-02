import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';
import { AppError } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-B6-OBS-023', key: 'b6MaintenanceStatus', name: 'Maintenance Status Monitoring', status: 'built' },
  (ctx) => ({
    /** What a user or integrator should be told right now: active windows, upcoming ones, degraded dependencies and the published notices. Public-safe: no internals. */
    async current() {
      await ctx.svc.b6Maintenance.advance(); const now = ctx.clock.now(); const q = async (sql, p) => (await ctx.db.query(sql, p)).rows;
      const active = (await q("SELECT id, title, kind, starts_at, ends_at, effects FROM b6_maintenance WHERE status='active' ORDER BY starts_at", [])).map((r) => ({ ...r, effects: pj(r.effects, []) }));
      const upcoming = (await q("SELECT id, title, kind, starts_at, ends_at, effects FROM b6_maintenance WHERE status='scheduled' AND starts_at <= $1 ORDER BY starts_at LIMIT 10", [new Date(now + 7 * 86400000).toISOString()])).map((r) => ({ ...r, effects: pj(r.effects, []) }));
      const dep = await ctx.svc.b5OptionalDeps?.state?.() || []; const degraded = (Array.isArray(dep) ? dep : Object.values(dep)).filter((d) => d && d.state && d.state !== 'closed').map((d) => d.name || d.id).filter(Boolean);
      const notices = await q("SELECT id, severity, title, body, published_at FROM b6_notices WHERE status='published' AND (ends_at IS NULL OR ends_at > $1) ORDER BY published_at DESC LIMIT 10", [new Date(now).toISOString()]);
      const effects = new Set(active.flatMap((a) => a.effects)); const level = effects.has('full_outage') ? 'outage' : active.length || degraded.length ? 'degraded' : 'operational'; return { level, active, upcoming, degradedDependencies: degraded, notices, blocksNewSessions: effects.has('no_new_sessions') || effects.has('full_outage') };
    },
    /** Guard for session creation: refuses new sessions during a window that says so (running sessions are never touched). */
    async assertNewSessionsAllowed() { const c = await this.current(); if (c.blocksNewSessions) throw new AppError(503, 'maintenance', 'Exams cannot be started during scheduled maintenance'); return true; },
  }),
);
