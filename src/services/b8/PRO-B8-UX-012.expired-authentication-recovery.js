import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';

export const WARN_BEFORE_MS = 300000;
export default defineService(
  { code: 'PRO-B8-UX-012', key: 'b8UxAuthRecovery', name: 'Expired-Authentication Recovery', status: 'ui_untested', limitations: 'Expiry stages and the return-path rules are tested through the API; the sign-in redirect and draft restore were not run in a browser, and there is no live identity provider here to sign the person back in.' },
  (ctx) => ({
    /** Where a token stands: ok, expiring (warn the person while they can still save work), or expired. */
    stage(expSec, now = ctx.clock.now()) { if (!Number.isFinite(Number(expSec))) throw badRequest('exp required'); const left = Number(expSec) * 1000 - now; return left <= 0 ? { stage: 'expired', msLeft: 0 } : left <= WARN_BEFORE_MS ? { stage: 'expiring', msLeft: left, warnInMs: 0 } : { stage: 'ok', msLeft: left, warnInMs: left - WARN_BEFORE_MS }; },
    /** Only paths inside this application may be a return target (no open redirect). */
    safeReturnTo(path) { const s = String(path || ''); if (!s.startsWith('/app/') && s !== '/app') return '/app/'; if (/^\/\/|\\|[\u0000-\u001f]|:\/\//.test(s) || s.includes('..')) return '/app/'; return s.slice(0, 300); },
    /** What the page does when a call comes back 401: save the draft, go to sign-in, come back to the same place, restore the draft. */
    plan({ draftKey = null, returnTo = '/app/', loginUrl = null } = {}) { const back = this.safeReturnTo(returnTo); return { steps: [...(draftKey ? [{ do: 'save_draft', key: draftKey }] : []), { do: 'announce', text: 'Your session has ended. Sign in again to continue; your work is saved.', politeness: 'assertive' }, { do: 'redirect', to: loginUrl ? `${loginUrl}${loginUrl.includes('?') ? '&' : '?'}return_to=${encodeURIComponent(back)}` : '/app/' }, ...(draftKey ? [{ do: 'restore_draft_after_return', key: draftKey }] : [])], returnTo: back, tokenInUrl: false }; },
  }),
);
