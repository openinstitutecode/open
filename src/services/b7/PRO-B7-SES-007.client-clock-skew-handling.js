import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { put, rows, round, nowIso } from './_util.js';

const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export default defineService(
  { code: 'PRO-B7-SES-007', key: 'b7ClientSkew', name: 'Client Clock Skew Handling', status: 'built' },
  (ctx) => ({
    classify(skewMs) { const a = Math.abs(skewMs); return a <= 2000 ? 'ok' : a <= 30000 ? 'notable' : 'large'; },
    /** Notes how far the candidate's clock is from the server's on this request. The deadline is always the server's, so skew never changes when the exam ends; it only changes what the on-screen countdown should show. A large skew is never held against the candidate. */
    async observe(sessionId, clientNowMs) {
      if (!Number.isFinite(Number(clientNowMs))) throw badRequest('clientNowMs (milliseconds since epoch) required'); const skew = Number(clientNowMs) - ctx.clock.now(); await put(ctx, 'b7_client_skew', { session_id: sessionId, skew_ms: skew, at: nowIso(ctx) }); return { skewMs: Math.round(skew), level: this.classify(skew), ...(await this.estimate(sessionId)) };
    },
    /** Median of the last five observations: one slow request does not move it. */
    async estimate(sessionId) { const r = await rows(ctx, 'SELECT skew_ms FROM b7_client_skew WHERE session_id=$1 ORDER BY at DESC LIMIT 5', [sessionId]); if (!r.length) return { samples: 0, estimateMs: null }; const e = median(r.map((x) => Number(x.skew_ms))); return { samples: r.length, estimateMs: round(e), level: this.classify(e) }; },
    /** What the candidate's screen should show: the server's remaining time expressed against the candidate's own clock, so a clock that is five minutes fast does not show five minutes less. */
    async displayDeadline(sessionId, serverDeadlineMs) { const e = await this.estimate(sessionId); const off = e.estimateMs ?? 0; return { serverDeadlineMs, clientDeadlineMs: Math.round(serverDeadlineMs + off), correctedBy: Math.round(off), note: e.estimateMs === null ? 'no skew data yet; showing server time' : null }; },
  }),
);
