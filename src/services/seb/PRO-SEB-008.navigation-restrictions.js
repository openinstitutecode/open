import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { lockdownOf } from './_lockdown.js';

const ACTIONS = { new_window: 'newWindows', back: 'backForward', forward: 'backForward', address_bar: 'addressBar', reload: 'reload' };

export default defineService(
  { code: 'PRO-SEB-008', key: 'navigationRestrictions', name: 'Navigation Restrictions', status: 'blackbox',
    limitations: 'Navigation controls (new window, back/forward, address bar, reload) are decided server-side; the page blocks window.open and keys and reports them (tested in Chromium). Real Safe Exam Browser was not available, so SEB-side enforcement has not been run. The in-page guard (public/lockdown-client.js) runs in a real Chromium page and is tested there; the page cannot stop OS-level capture, other applications, or a user who disables scripts, so SEB or an OS control remains the backstop.', },
  (ctx) => ({
    async evaluate(session, { action, url }) {
      if (action === 'url') return ctx.svc.urlAllowlist.evaluate(session, { url });
      const key = ACTIONS[action];
      if (!key) throw badRequest(`action must be one of url, ${Object.keys(ACTIONS).join(', ')}`);
      const mode = (lockdownOf(session).navigation || {})[key] || 'block';
      if (mode === 'allow') return { allowed: true, action };
      await ctx.record(session.id, { type: 'navigation_blocked', source: 'server:navigation', payload: { action, reason: 'policy_blocks_action' } });
      return { allowed: false, action, reason: 'policy_blocks_action' };
    },
  }),
);
