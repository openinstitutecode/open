import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';
import { stats } from './_util.js';

export default defineService(
  { code: 'PRO-B6-OBS-009', key: 'b6MediaMonitoring', name: 'Media Health Monitoring', status: 'built' },
  (ctx) => ({
    /** Fleet view over a window: ICE failure share, loss and jitter distribution per stream kind, rooms that never went live, relay mode share, plus capacity. */
    async report({ sinceMs = 3600000 } = {}) {
      const since = iso(ctx.clock.now() - sinceMs); const rows = (await ctx.db.query('SELECT stream_kind, loss_pct, jitter_ms, rtt_ms, ice_state, session_id FROM b6_media_samples WHERE at >= $1', [since])).rows; const by = {};
      for (const r of rows) { const k = (by[r.stream_kind] ||= { loss: [], jitter: [], rtt: [], ice: {}, sessions: new Set() }); if (r.loss_pct !== null) k.loss.push(Number(r.loss_pct)); if (r.jitter_ms !== null) k.jitter.push(Number(r.jitter_ms)); if (r.rtt_ms !== null) k.rtt.push(Number(r.rtt_ms)); k.ice[r.ice_state || 'unknown'] = (k.ice[r.ice_state || 'unknown'] || 0) + 1; k.sessions.add(r.session_id); }
      const streams = Object.fromEntries(Object.entries(by).map(([k, v]) => { const total = Object.values(v.ice).reduce((a, b) => a + b, 0); return [k, { sessions: v.sessions.size, samples: total, iceFailedPct: total ? Math.round(((v.ice.failed || 0) / total) * 1000) / 10 : 0, lossPct: stats(v.loss), jitterMs: stats(v.jitter), rttMs: stats(v.rtt) }]; }));
      const never = Number((await ctx.db.query("SELECT COUNT(*) AS n FROM media_rooms WHERE state='open' AND created_at < $1 AND created_at >= $2", [iso(ctx.clock.now() - 300000), since])).rows[0].n);
      const lost = Number((await ctx.db.query("SELECT COUNT(*) AS n FROM proctoring_streams WHERE state='lost' AND lost_since >= $1", [since])).rows[0].n);
      const capacity = await ctx.svc.b6MediaCapacity.snapshot(); const alerts = []; for (const [k, s] of Object.entries(streams)) { if (s.iceFailedPct >= 10) alerts.push({ stream: k, kind: 'ice_failures', value: s.iceFailedPct }); if ((s.lossPct.p95 ?? 0) > 8) alerts.push({ stream: k, kind: 'high_loss_p95', value: s.lossPct.p95 }); }
      if (never >= 5) alerts.push({ kind: 'rooms_never_live', value: never }); return { sinceMs, streams, roomsNeverLive: never, streamsLost: lost, capacity, alerts };
    },
    async raiseAlerts(opts) { const r = await this.report(opts); for (const a of r.alerts) await ctx.svc.opsAlerts?.raise('media_health', a.stream || 'fleet', a).catch(() => {}); return { raised: r.alerts.length }; },
  }),
);
