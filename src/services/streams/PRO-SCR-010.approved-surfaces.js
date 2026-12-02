import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { attest } from '../../kernel/attest.js';

const RANK = { browser: 0, window: 1, monitor: 2 };

export default defineService(
  { code: 'PRO-SCR-010', key: 'approvedSurfaces', name: 'Approved Screen Regions', status: 'blackbox',
    limitations: 'BATCH 3: the browser-side code that completes this feature (public/proctor-probe.js, public/proctor-client.js) is now written but has NOT been run in any real browser, camera, phone or throttled network, so the whole feature is untested end to end. Earlier note: Checks the kind of surface the candidate shared (whole monitor, one window or one browser tab) against the policy requirement (screen.requiredSurface, default whole monitor). It cannot see what a region contains, and the displaySurface value comes from the browser (Chromium only). Sharing less than required is flagged for human review, not blocked.' },
  (ctx) => ({
    async report(session, { surface }) {
      const s = pj(session.policy_snapshot);
      if (s.screen.mode === 'off') throw badRequest('Screen capture is not part of this examination', null, 'screen_off');
      if (!(surface in RANK)) throw badRequest('surface must be monitor, window or browser');
      const need = s.screen.requiredSurface || 'monitor';
      const ok = RANK[surface] >= RANK[need];
      await attest(ctx, session.id, 'screen_surface', session.student_ref, { surface, required: need, ok });
      if (!ok) await ctx.record(session.id, { type: 'screen_surface_not_approved', source: 'server:surface-check', payload: { surface, required: need } });
      return { ok, surface, required: need, advice: ok ? null : 'Stop sharing and share your entire screen when asked.' };
    },
  }),
);
