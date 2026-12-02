import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { iso, ms, uuid } from '../../kernel/util.js';

export const KINDS = ['primary_cam', 'secondary_cam', 'mic', 'screen'];
export const ICE = ['new', 'checking', 'connected', 'completed', 'disconnected', 'failed', 'closed'];
const RANK = { good: 0, unknown: 0, degraded: 1, poor: 2, failed: 3 };

export default defineService(
  { code: 'PRO-B6-MED-005', key: 'b6MediaHealth', name: 'Media Connection Health', status: 'built' },
  (ctx) => ({
    /** Folds ICE state, round-trip time, loss and jitter into one verdict per stream. */
    verdict({ ice, rttMs, lossLevel, jitterLevel }) {
      if (ice === 'failed' || ice === 'closed') return 'failed'; if (ice === 'disconnected') return 'poor';
      const rtt = rttMs === null || rttMs === undefined ? 'unknown' : rttMs <= 200 ? 'good' : rttMs <= 500 ? 'degraded' : 'poor';
      return [rtt, lossLevel, jitterLevel].reduce((w, x) => (RANK[x] > RANK[w] ? x : w), 'good');
    },
    /** One report from the candidate's browser (signed in-exam request). Counters are cumulative; the previous sample turns them into loss for the interval. */
    async ingest(session, { kind, iceState, rttMs = null, packetsLost = null, packetsReceived = null, jitterSec = null, bitrateKbps = null }) {
      if (!KINDS.includes(kind)) throw badRequest(`kind must be one of ${KINDS.join(', ')}`); if (iceState && !ICE.includes(iceState)) throw badRequest('unknown ICE state');
      const num = (v, max) => (v === null || v === undefined ? null : Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= max ? Number(v) : undefined); const rtt = num(rttMs, 60000); const br = num(bitrateKbps, 1e6); if (rtt === undefined || br === undefined) throw badRequest('metric out of range');
      const prev = (await ctx.db.query('SELECT loss_pct, bitrate_kbps FROM b6_media_samples WHERE session_id=$1 AND stream_kind=$2 ORDER BY at DESC LIMIT 1', [session.id, kind])).rows[0];
      const last = ctx.b6LastCounters?.get(`${session.id}:${kind}`); const cur = packetsLost !== null && packetsReceived !== null ? { packetsLost: Number(packetsLost), packetsReceived: Number(packetsReceived) } : null;
      (ctx.b6LastCounters ||= new Map()).set(`${session.id}:${kind}`, cur); if (ctx.b6LastCounters.size > 20000) ctx.b6LastCounters.delete(ctx.b6LastCounters.keys().next().value);
      const loss = ctx.svc.b6PacketLoss.between(last, cur); const jit = jitterSec === null ? null : ctx.svc.b6Jitter.toMs(jitterSec);
      const verdict = this.verdict({ ice: iceState, rttMs: rtt, lossLevel: ctx.svc.b6PacketLoss.classify(loss), jitterLevel: ctx.svc.b6Jitter.classify(jit) });
      await ctx.db.query('INSERT INTO b6_media_samples (id,session_id,stream_kind,rtt_ms,loss_pct,jitter_ms,bitrate_kbps,ice_state,at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [uuid(), session.id, kind, rtt, loss, jit, br, iceState || null, iso(ctx.clock.now())]);
      if (verdict === 'failed' || verdict === 'poor') await ctx.record(session.id, { type: 'stream_quality_poor', source: 'client', payload: { stream: kind, verdict, iceState: iceState || null, lossPct: loss, jitterMs: jit, rttMs: rtt } }).catch(() => {});
      return { kind, verdict, lossPct: loss, jitterMs: jit, advice: verdict === 'poor' || verdict === 'failed' ? 'lower_quality_or_reconnect' : null, changed: !prev };
    },
    async status(sessionId) {
      const out = {}; for (const kind of KINDS) {
        const rows = (await ctx.db.query('SELECT rtt_ms, loss_pct, jitter_ms, ice_state, at FROM b6_media_samples WHERE session_id=$1 AND stream_kind=$2 ORDER BY at DESC LIMIT 20', [sessionId, kind])).rows; if (!rows.length) continue;
        const l = rows[0]; out[kind] = { verdict: this.verdict({ ice: l.ice_state, rttMs: l.rtt_ms === null ? null : Number(l.rtt_ms), lossLevel: ctx.svc.b6PacketLoss.classify(l.loss_pct === null ? null : Number(l.loss_pct)), jitterLevel: ctx.svc.b6Jitter.classify(l.jitter_ms === null ? null : Number(l.jitter_ms)) }), samples: rows.length, lastAt: ms(l.at), loss: ctx.svc.b6PacketLoss.summarise(rows.reverse().map((r) => (r.loss_pct === null ? null : Number(r.loss_pct)))), jitter: ctx.svc.b6Jitter.summarise(rows.map((r) => (r.jitter_ms === null ? null : Number(r.jitter_ms)))) };
      } return out;
    },
  }),
);
