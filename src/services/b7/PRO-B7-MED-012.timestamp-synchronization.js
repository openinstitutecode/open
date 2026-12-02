import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { put, rows, round, nowIso } from './_util.js';

const MAX_RTT = 5000;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export default defineService(
  { code: 'PRO-B7-MED-012', key: 'b7TimeSync', name: 'Timestamp Synchronization', status: 'built' },
  (ctx) => ({
    /** Server half of an NTP-style exchange: the client sends t0, we reply with receive and send times from the one authoritative clock. */
    exchange(t0) { const t1 = ctx.clock.now(); if (!Number.isFinite(Number(t0))) throw badRequest('t0 (client send time, ms) required'); return { t0: Number(t0), t1, t2: ctx.clock.now() }; },
    /** offset = ((t1-t0)+(t2-t3))/2 (client clock + offset = server time); rtt = (t3-t0)-(t2-t1). Implausible samples are refused, not averaged in. */
    compute({ t0, t1, t2, t3 }) {
      const v = [t0, t1, t2, t3].map(Number); if (v.some((x) => !Number.isFinite(x))) throw badRequest('t0..t3 must be numbers'); const [a, b, c, d] = v;
      const rtt = (d - a) - (c - b); if (rtt < 0) throw badRequest('negative round trip: timestamps are inconsistent', null, 'bad_timestamps'); if (rtt > MAX_RTT) throw badRequest(`round trip ${Math.round(rtt)} ms is too slow to estimate the offset`, null, 'rtt_too_high');
      return { offsetMs: round(((b - a) + (c - d)) / 2), rttMs: round(rtt) };
    },
    async record(sessionId, deviceId, sample) { const r = this.compute(sample); await put(ctx, 'b7_clock_samples', { session_id: sessionId, device_id: deviceId, offset_ms: r.offsetMs, rtt_ms: r.rttMs, at: nowIso(ctx) }); return { ...r, ...(await this.estimate(sessionId, deviceId)) }; },
    /** Median offset of the lowest-round-trip half of the last 20 samples: low-latency exchanges are the most trustworthy. */
    async estimate(sessionId, deviceId) {
      const r = await rows(ctx, 'SELECT offset_ms,rtt_ms FROM b7_clock_samples WHERE session_id=$1 AND device_id=$2 ORDER BY at DESC LIMIT 20', [sessionId, deviceId]); if (!r.length) return { samples: 0, offsetMs: null, uncertaintyMs: null };
      const best = r.map((x) => ({ o: Number(x.offset_ms), rtt: Number(x.rtt_ms) })).sort((x, y) => x.rtt - y.rtt).slice(0, Math.max(1, Math.ceil(r.length / 2)));
      return { samples: r.length, offsetMs: round(median(best.map((x) => x.o))), uncertaintyMs: round(Math.max(...best.map((x) => x.rtt)) / 2) };
    },
    async toServerTime(sessionId, deviceId, clientTs) { const e = await this.estimate(sessionId, deviceId); if (e.offsetMs === null) return { serverTs: Number(clientTs), corrected: false, uncertaintyMs: null }; return { serverTs: Math.round(Number(clientTs) + e.offsetMs), corrected: true, uncertaintyMs: e.uncertaintyMs }; },
    async skewReport(sessionId) {
      const devs = await rows(ctx, 'SELECT DISTINCT device_id FROM b7_clock_samples WHERE session_id=$1', [sessionId]); const out = [];
      for (const d of devs) { const e = await this.estimate(sessionId, d.device_id); out.push({ deviceId: d.device_id, ...e, level: Math.abs(e.offsetMs) > 5000 ? 'large' : Math.abs(e.offsetMs) > 1000 ? 'notable' : 'small' }); } return out;
    },
  }),
);
