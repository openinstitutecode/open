import { defineService } from '../../kernel/define.js';

export default defineService(
  {
    code: 'PRO-AUD-007', key: 'audioQuality', name: 'Audio Quality Monitoring', status: 'blackbox',
    limitations: 'BATCH 3: the browser-side code that completes this feature (public/proctor-probe.js, public/proctor-client.js) is now written but has NOT been run in any real browser, camera, phone or throttled network, so the whole feature is untested end to end. Earlier note: Works on RMS level / peak / clipping ratio values computed in the client (Web Audio AnalyserNode); the server never receives or decodes audio here. Client sampler not run on real devices in this batch.',
  },
  (ctx) => ({
    /** metrics.level (0-1 RMS), metrics.peak (0-1), metrics.clipRatio (0-1 share of clipped samples). */
    evaluate(m) {
      const p = [];
      if (typeof m.level === 'number' && m.level < 0.002) p.push('silent_or_muted');
      if (typeof m.clipRatio === 'number' && m.clipRatio > 0.05) p.push('clipping');
      if (typeof m.level === 'number' && m.level > 0.6) p.push('excessive_noise');
      return p;
    },
    async assess(session, m) {
      const problems = this.evaluate(m);
      const st = (ctx._audQ ||= new Map());
      const cur = st.get(session.id) || { bad: 0, last: 0 };
      cur.bad = problems.length ? cur.bad + 1 : 0;
      if (cur.bad >= 3 && ctx.clock.now() - cur.last > 180000) {
        cur.last = ctx.clock.now();
        await ctx.record(session.id, { type: 'stream_quality_poor', payload: { kind: 'mic', problems, level: m.level, clipRatio: m.clipRatio ?? null } });
      }
      st.set(session.id, cur);
      return problems;
    },
  }),
);
