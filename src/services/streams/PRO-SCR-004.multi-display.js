import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { attest, latest } from '../../kernel/attest.js';

export const validDisplays = (displays) => {
  if (!Array.isArray(displays) || !displays.length || displays.length > 8) throw badRequest('displays must list 1-8 displays');
  return displays.map((d) => {
    if (!Number.isInteger(d.width) || !Number.isInteger(d.height) || d.width < 100 || d.width > 20000 || d.height < 100 || d.height > 20000) throw badRequest('each display needs integer width and height');
    return { width: d.width, height: d.height, primary: !!d.primary };
  });
};

export default defineService(
  { code: 'PRO-SCR-004', key: 'multiDisplay', name: 'Multi-Display Awareness', status: 'blackbox',
    limitations: 'BATCH 3: the browser-side code that completes this feature (public/proctor-probe.js, public/proctor-client.js) is now written but has NOT been run in any real browser, camera, phone or throttled network, so the whole feature is untested end to end. Earlier note: Compares the number of displays the client reports with the policy limit (screen.maxDisplays, default 1) and records the first report as the baseline. The browser exposes display count only on some platforms and the client can under-report, so this is an awareness signal for a human reviewer, never proof. Candidates with an approved assistive-technology accommodation may legitimately use a second display.' },
  (ctx) => ({
    async report(session, { displays }) {
      const list = validDisplays(displays);
      const s = pj(session.policy_snapshot);
      const max = s.screen.maxDisplays ?? 1;
      const exempt = (s.lockdown.assistiveAllowances || []).length > 0;
      if (!(await latest(ctx, session.id, 'display_baseline'))) await attest(ctx, session.id, 'display_baseline', session.student_ref, { displays: list });
      const over = list.length > max && !exempt;
      if (over) await ctx.record(session.id, { type: 'extra_display_detected', source: 'server:multi-display', payload: { count: list.length, max } });
      return { count: list.length, max, ok: !over, exempt: list.length > max && exempt };
    },
  }),
);
