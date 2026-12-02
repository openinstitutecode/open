import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  {
    code: 'PRO-AUD-003', key: 'audioActivity', name: 'Audio Activity Detection', status: 'blackbox',
    limitations: 'BATCH 3: the browser-side code that completes this feature (public/proctor-probe.js, public/proctor-client.js) is now written but has NOT been run in any real browser, camera, phone or throttled network, so the whole feature is untested end to end. Earlier note: Aggregates client-computed RMS levels: flags sustained high activity for human review only. No speech recognition or speaker identification. Needs the client sampler, which has not been run on real devices in this batch.',
  },
  (ctx) => ({
    /** `level` samples above `threshold` for `needed` consecutive reports → one audio_activity_sustained indicator per episode. */
    async observe(session, level, { threshold = 0.15, needed = 4 } = {}) {
      if (pj(session.policy_snapshot).microphone.mode === 'off') return { flagged: false, reason: 'microphone_off' };
      const map = (ctx._audAct ||= new Map());
      const cur = map.get(session.id) || { n: 0, flagged: false };
      if (level >= threshold) {
        cur.n++;
        if (cur.n >= needed && !cur.flagged) {
          cur.flagged = true;
          await ctx.record(session.id, { type: 'audio_activity_sustained', source: 'server:level-rule', confidence: Math.min(0.9, 0.5 + cur.n * 0.05), modelRef: { name: 'level-rule', version: '1', threshold }, payload: { level, consecutive: cur.n } });
        }
      } else { cur.n = 0; cur.flagged = false; }
      map.set(session.id, cur);
      return { flagged: cur.flagged };
    },
  }),
);
