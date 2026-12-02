import { defineService } from '../../kernel/define.js';
import { AppError } from '../../kernel/errors.js';
import { iso, j, uuid } from '../../kernel/util.js';

export const DEFAULT_LIMITS = { rooms: 400, viewers: 600, backlogSignals: 5000 };

export default defineService(
  { code: 'PRO-B6-MED-024', key: 'b6MediaCapacity', name: 'Media Capacity Monitoring', status: 'built' },
  (ctx) => ({
    limits() { const n = (k, d) => (Number(process.env[k]) > 0 ? Number(process.env[k]) : d); return { rooms: n('PROCTOR_MEDIA_MAX_ROOMS', DEFAULT_LIMITS.rooms), viewers: n('PROCTOR_MEDIA_MAX_VIEWERS', DEFAULT_LIMITS.viewers), backlogSignals: n('PROCTOR_MEDIA_MAX_BACKLOG', DEFAULT_LIMITS.backlogSignals) }; },
    async snapshot({ persist = false } = {}) {
      const q = async (sql) => Number((await ctx.db.query(sql)).rows[0].n); const L = this.limits();
      const m = { rooms: await q("SELECT COUNT(*) AS n FROM media_rooms WHERE state IN ('open','live')"), liveRooms: await q("SELECT COUNT(*) AS n FROM media_rooms WHERE state='live'"), viewers: await q('SELECT COUNT(*) AS n FROM media_viewers WHERE left_at IS NULL'), backlogSignals: await q('SELECT COUNT(*) AS n FROM media_signals WHERE consumed_at IS NULL'), externalRooms: await q("SELECT COUNT(*) AS n FROM media_rooms WHERE state IN ('open','live') AND provider='external'") };
      const use = { rooms: m.rooms / L.rooms, viewers: m.viewers / L.viewers, backlogSignals: m.backlogSignals / L.backlogSignals }; const worst = Math.max(...Object.values(use)); const level = worst >= 1 ? 'saturated' : worst >= 0.8 ? 'high' : 'ok';
      if (persist) await ctx.db.query('INSERT INTO b6_resource_samples (id,scope,metrics,at) VALUES ($1,$2,$3,$4)', [uuid(), 'media', j({ ...m, level }), iso(ctx.clock.now())]);
      return { ...m, limits: L, utilisation: Object.fromEntries(Object.entries(use).map(([k, v]) => [k, Math.round(v * 1000) / 10])), level };
    },
    /** New live rooms are refused when saturated, so existing exams keep their media instead of everyone degrading. Re-opening an existing room is always allowed. */
    async admitRoom(sessionId, kind) {
      const existing = (await ctx.db.query('SELECT id FROM media_rooms WHERE session_id=$1 AND kind=$2', [sessionId, kind])).rows[0]; if (existing) return { admitted: true, reopened: true };
      const s = await this.snapshot(); if (s.level === 'saturated') { await ctx.svc.opsAlerts?.raise('media_capacity', 'media', { rooms: s.rooms, viewers: s.viewers }).catch(() => {}); throw new AppError(503, 'media_at_capacity', 'Live monitoring is at capacity; continue the exam, the invigilator will be notified', { retryAfterSec: 30 }); } return { admitted: true, reopened: false };
    },
    async history(limit = 100) { return (await ctx.db.query("SELECT metrics, at FROM b6_resource_samples WHERE scope='media' ORDER BY at DESC LIMIT $1", [limit])).rows; },
  }),
);
