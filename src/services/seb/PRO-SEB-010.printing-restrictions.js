import { defineService } from '../../kernel/define.js';
import { lockdownOf } from './_lockdown.js';

export default defineService(
  { code: 'PRO-SEB-010', key: 'printingRestrictions', name: 'Printing Restrictions', status: 'blackbox',
    limitations: 'Ctrl/Cmd+P and window.print() are intercepted and audited in the page (tested in Chromium). Real Safe Exam Browser was not available, so SEB-side enforcement has not been run. The in-page guard (public/lockdown-client.js) runs in a real Chromium page and is tested there; the page cannot stop OS-level capture, other applications, or a user who disables scripts, so SEB or an OS control remains the backstop.', },
  (ctx) => ({
    async evaluate(session) {
      const mode = lockdownOf(session).printing || 'block';
      if (mode === 'allow') return { allowed: true, policy: mode };
      await ctx.record(session.id, { type: 'print_attempt', source: 'server:printing-policy', payload: { policy: mode } });
      return { allowed: false, policy: mode };
    },
  }),
);
