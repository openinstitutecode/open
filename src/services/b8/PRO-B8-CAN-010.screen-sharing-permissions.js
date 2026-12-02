import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-010', key: 'b8CanScreenHelp', name: "Screen-Sharing Permissions Guidance", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** Says what to choose in the browser's share picker, and whether what was shared is acceptable. */
    guide(browser) { const common = ['Choose "Entire screen" (not a window or a tab).', 'Tick "Share system audio" only if told to.', 'Do not stop sharing until you submit.']; const by = { chrome: ['In the box that appears, open the "Entire Screen" tab and click your screen.', 'Press Share.'], edge: ['In the box that appears, open the "Entire Screen" tab and click your screen.', 'Press Share.'], firefox: ['Choose "Entire screen" in the Share list, then Allow.'], safari: ['Choose "Entire Screen" then Allow. On a Mac, you may need to allow your browser in System Settings > Privacy & Security > Screen Recording, then restart the browser.'] }; return { browser: by[browser] ? browser : 'other', steps: [...(by[browser] || ['Follow your browser\'s prompt and choose the entire screen.']), ...common] }; },
    /** The surface type the browser reports (monitor, window, browser) decides acceptance. */
    async verify(p, sessionId, { displaySurface, multipleMonitors = false }) { const s = await candSession(ctx, p, sessionId); const pol = policyOf(s); const need2 = pol.screen?.mode && pol.screen.mode !== 'off'; if (!need2) return { ok: true, required: false }; if (!['monitor', 'window', 'browser'].includes(displaySurface)) throw badRequest('displaySurface must be monitor, window or browser'); const ok = displaySurface === 'monitor'; return { ok, required: true, surface: displaySurface, problem: ok ? null : `You shared a ${displaySurface}. The whole screen is needed.`, retry: !ok, multipleMonitorsNote: multipleMonitors ? 'Only one monitor may be used. Disconnect other screens, or ask for help.' : null }; },
  }),
);
