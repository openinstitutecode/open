import { defineService } from '../../kernel/define.js';

const DARK_LUMA = 12;       // mean brightness 0-255 below this = lens covered / black frame
const FLAT_STDDEV = 3;      // almost no pixel variance = covered or frozen
const REPORTS_NEEDED = 3;   // consecutive reports, so a brief blink or lighting change is not flagged

export default defineService(
  {
    code: 'PRO-CAM-008', key: 'occlusion', name: 'Camera Occlusion Detection', status: 'blackbox',
    limitations: 'BATCH 3: the browser-side code that completes this feature (public/proctor-probe.js, public/proctor-client.js) is now written but has NOT been run in any real browser, camera, phone or throttled network, so the whole feature is untested end to end. Earlier note: Detects sustained darkness / flat frames from luma statistics (mean, std-dev) that the client computes from its video frames; the server cannot independently decode live video. Major scene-change detection is not implemented. The client-side luma sampler (public/proctor-client.js) has not been run on real cameras in this batch.',
  },
  (ctx) => ({
    /** Pure classifier: is this single sample "covered-looking"? */
    covered(m) {
      return typeof m.luma === 'number' && (m.luma < DARK_LUMA || (typeof m.lumaStdDev === 'number' && m.lumaStdDev < FLAT_STDDEV && m.luma < 40));
    },
    /** Emits one `camera_occluded` event per occlusion episode after REPORTS_NEEDED consecutive covered samples. */
    async observe(session, kind, m) {
      const map = (ctx._occ ||= new Map());
      const k = `${session.id}:${kind}`;
      const cur = map.get(k) || { n: 0, flagged: false };
      if (this.covered(m)) {
        cur.n++;
        if (cur.n >= REPORTS_NEEDED && !cur.flagged) {
          cur.flagged = true;
          await ctx.record(session.id, { type: 'camera_occluded', category: 'ai', source: 'server:luma-rule', payload: { kind, luma: m.luma, lumaStdDev: m.lumaStdDev ?? null, consecutive: cur.n }, confidence: 0.7, modelRef: { name: 'luma-rule', version: '1' } });
        }
      } else { cur.n = 0; cur.flagged = false; }
      map.set(k, cur);
      return { covered: cur.flagged };
    },
  }),
);
