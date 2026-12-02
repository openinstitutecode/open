import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';
import { badRequest } from '../../kernel/errors.js';
import { attest, latest } from '../../kernel/attest.js';
import { median } from '../ai/_detector.js';

export default defineService(
  { code: 'PRO-2CAM-011', key: 'streamSync', name: 'Stream Synchronization', status: 'built' },
  (ctx) => ({
    /**
     * NTP-style clock estimate for one device. Each sample is {t1, t4, serverTime}: client send time, client receive time and the server time in the reply.
     * offset = serverTime - (t1+t4)/2; the three lowest-delay samples are used (least queueing noise) and the median is taken.
     */
    estimateOffset(samples) {
      if (!Array.isArray(samples) || samples.length < 3 || samples.length > 50) throw badRequest('Send 3-50 clock samples');
      const use = samples.map((s) => { if (![s.t1, s.t4, s.serverTime].every(Number.isFinite) || s.t4 < s.t1 || s.t4 - s.t1 > 10000) throw badRequest('each sample needs finite t1 <= t4 (round trip under 10 s) and serverTime'); return { delay: s.t4 - s.t1, offset: s.serverTime - (s.t1 + s.t4) / 2 }; }).sort((a, b) => a.delay - b.delay).slice(0, 3);
      const offs = use.map((u) => u.offset);
      return { offsetMs: Math.round(median(offs)), jitterMs: Math.round(Math.max(...offs) - Math.min(...offs)), bestDelayMs: use[0].delay };
    },
    async recordOffset(session, deviceId, samples) {
      const e = this.estimateOffset(samples);
      await attest(ctx, session.id, 'clock_offset', session.student_ref, e, deviceId);
      return e;
    },
    /** Converts a device-local timestamp (e.g. a bookmark or segment time) to server time, or says it cannot. */
    async toServerTime(sessionId, deviceId, clientMs) {
      const o = await latest(ctx, sessionId, 'clock_offset', deviceId);
      return o ? { serverMs: clientMs + o.payload.offsetMs, uncertaintyMs: o.payload.jitterMs + Math.ceil(o.payload.bestDelayMs / 2) } : { serverMs: null, reason: 'no_clock_samples' };
    },
    async offsets(sessionId) {
      const devs = (await ctx.db.query('SELECT id, role FROM proctoring_devices WHERE session_id=$1', [sessionId])).rows;
      const out = []; for (const d of devs) { const o = await latest(ctx, sessionId, 'clock_offset', d.id); if (o) out.push({ deviceId: d.id, role: d.role, ...o.payload }); }
      return out;
    },
    async align(sessionId) {
      const st = (await ctx.db.query('SELECT kind, state, started_at, last_frame_at, lost_since FROM proctoring_streams WHERE session_id=$1', [sessionId])).rows;
      const live = st.filter((s) => s.started_at);
      const starts = live.map((s) => ms(s.started_at));
      const base = starts.length ? Math.min(...starts) : null;
      return { timebase: 'server_receive_time', sessionId, streams: st.map((s) => ({ kind: s.kind, state: s.state, startedAt: ms(s.started_at), lastFrameAt: ms(s.last_frame_at), offsetFromFirstMs: s.started_at ? ms(s.started_at) - base : null })),
        maxStartSkewMs: starts.length > 1 ? Math.max(...starts) - Math.min(...starts) : 0, precision: 'reporting interval; device clocks corrected where clock samples exist (see offsets())', offsets: await this.offsets(sessionId) };
    },
  }),
);
