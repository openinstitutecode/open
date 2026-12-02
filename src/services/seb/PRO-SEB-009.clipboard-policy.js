import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { lockdownOf } from './_lockdown.js';

export default defineService(
  { code: 'PRO-SEB-009', key: 'clipboardPolicy', name: 'Clipboard Policy', status: 'blackbox',
    limitations: 'Copy, cut, paste and the context menu are cancelled in the page and audited (tested in Chromium; clipboard contents are never read or sent). Real Safe Exam Browser was not available, so SEB-side enforcement has not been run. The in-page guard (public/lockdown-client.js) runs in a real Chromium page and is tested there; the page cannot stop OS-level capture, other applications, or a user who disables scripts, so SEB or an OS control remains the backstop.', },
  (ctx) => ({
    async evaluate(session, { action, target = 'exam' }) {
      if (!['copy', 'cut', 'paste'].includes(action)) throw badRequest('action must be copy, cut or paste');
      if (!['exam', 'external'].includes(target)) throw badRequest('target must be exam or external');
      const mode = lockdownOf(session).clipboard || 'block';
      const allowed = mode === 'allow' || (mode === 'within_exam' && target === 'exam');
      if (!allowed) await ctx.record(session.id, { type: 'clipboard_attempt', source: 'server:clipboard-policy', payload: { action, target, policy: mode } });
      return { allowed, policy: mode };
    },
  }),
);
