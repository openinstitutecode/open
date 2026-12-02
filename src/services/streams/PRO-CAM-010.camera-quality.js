import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

export const THRESHOLDS = { minWidth: 320, minHeight: 240, minFps: 5, minLuma: 25, maxLuma: 245 };

export default defineService(
  { code: 'PRO-CAM-010', key: 'cameraQuality', name: 'Camera Quality Monitoring', status: 'built' },
  (ctx) => ({
    /** Pure evaluation of reported metrics. Each problem is a reason string. */
    evaluate(m, t = THRESHOLDS) {
      const problems = [];
      if (m.width && m.height && (m.width < t.minWidth || m.height < t.minHeight)) problems.push('low_resolution');
      if (typeof m.fps === 'number' && m.fps < t.minFps) problems.push('low_frame_rate');
      if (typeof m.luma === 'number' && m.luma < t.minLuma) problems.push('too_dark');
      if (typeof m.luma === 'number' && m.luma > t.maxLuma) problems.push('overexposed');
      return problems;
    },
    /**
     * Records `stream_quality_poor` when quality has been poor in two consecutive reports (one noisy sample is
     * ignored) and not more than once every 2 minutes per stream, so an unusable feed is documented but not spammed.
     */
    async assess(session, kind, m) {
      const problems = this.evaluate(m);
      const key = `${kind}:qual`;
      const state = (ctx._qualState ||= new Map());
      const cur = state.get(session.id + key) || { bad: 0, lastEvent: 0 };
      cur.bad = problems.length ? cur.bad + 1 : 0;
      if (cur.bad >= 2 && ctx.clock.now() - cur.lastEvent > 120000) {
        cur.lastEvent = ctx.clock.now();
        await ctx.record(session.id, { type: 'stream_quality_poor', payload: { kind, problems, width: m.width, height: m.height, fps: m.fps, luma: m.luma } });
      }
      state.set(session.id + key, cur);
      return problems;
    },
  }),
);
