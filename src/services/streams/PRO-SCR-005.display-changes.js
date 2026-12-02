import { defineService } from '../../kernel/define.js';
import { latest, attest } from '../../kernel/attest.js';
import { validDisplays } from './PRO-SCR-004.multi-display.js';

const sig = (list) => list.map((d) => `${d.width}x${d.height}${d.primary ? 'p' : ''}`).sort().join('|');

export default defineService(
  { code: 'PRO-SCR-005', key: 'displayChanges', name: 'Display Configuration Changes', status: 'blackbox',
    limitations: 'BATCH 3: the browser-side code that completes this feature (public/proctor-probe.js, public/proctor-client.js) is now written but has NOT been run in any real browser, camera, phone or throttled network, so the whole feature is untested end to end. Earlier note: Compares each reported display layout with the previous one and records a display_change event with the difference (count and sizes only). Resizing a browser window or docking a laptop legitimately changes the layout, so a change is informational context for a human, not a violation. Depends on client reports.' },
  (ctx) => ({
    async report(session, { displays }) {
      const list = validDisplays(displays);
      const prev = await latest(ctx, session.id, 'display_layout');
      await attest(ctx, session.id, 'display_layout', session.student_ref, { displays: list });
      if (!prev) return { changed: false, first: true };
      if (sig(prev.payload.displays) === sig(list)) return { changed: false };
      const change = { from: { count: prev.payload.displays.length, layout: sig(prev.payload.displays) }, to: { count: list.length, layout: sig(list) } };
      await ctx.record(session.id, { type: 'display_change', source: 'server:display-diff', payload: change });
      return { changed: true, ...change };
    },
  }),
);
