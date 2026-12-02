import { defineService } from '../../kernel/define.js';

const BY_CODE = {
  invalid_pagination: { action: 'fix_input', title: 'That page is not available', retryable: false }, rate_limited: { action: 'wait', title: 'Too many requests', retryable: true }, unauthorized: { action: 'reauthenticate', title: 'Please sign in again', retryable: false },
  token_expired: { action: 'reauthenticate', title: 'Your session expired', retryable: false }, forbidden: { action: 'request_access', title: 'You do not have access', retryable: false }, not_found: { action: 'go_back', title: 'We could not find that', retryable: false },
  conflict: { action: 'reload', title: 'This changed while you were working', retryable: false }, gone: { action: 'go_back', title: 'This is no longer available', retryable: false }, export_expired: { action: 'regenerate', title: 'This export has expired', retryable: false },
  sensitive_content: { action: 'fix_input', title: 'Please remove personal details', retryable: false },
};
export default defineService(
  { code: 'PRO-B8-UX-008', key: 'b8UxErrors', name: 'Recoverable Error States', status: 'ui_untested', limitations: 'The mapping from API errors to a recovery action, and the back-off schedule, are tested through the API; the error panel was not seen in a browser.' },
  () => ({
    /** Turns an API error into what the person can do next. Never exposes stack traces or internal detail. */
    describe({ status = 0, code = '', message = '', retryAfterSec = null, details = null } = {}) {
      let r = BY_CODE[code]; if (!r) r = status === 0 ? { action: 'retry', title: 'You appear to be offline', retryable: true } : status === 400 ? { action: 'fix_input', title: 'Please check what you entered', retryable: false } : status === 401 ? BY_CODE.unauthorized : status === 403 ? BY_CODE.forbidden : status === 404 ? BY_CODE.not_found : status === 409 ? BY_CODE.conflict : status === 410 ? BY_CODE.gone : status === 429 ? BY_CODE.rate_limited : status >= 500 ? { action: 'retry', title: 'Something went wrong on our side', retryable: true } : { action: 'contact_support', title: 'Something went wrong', retryable: false };
      const safe = status >= 500 ? 'The service had a problem. Your work has not been lost.' : String(message || '').replace(/\s+/g, ' ').slice(0, 200);
      return { ...r, message: safe, retryAfterMs: r.action === 'wait' ? Math.max(1, Number(retryAfterSec) || 1) * 1000 : null, fields: status === 400 && details && typeof details === 'object' ? Object.keys(details).slice(0, 20) : [], supportHint: r.action === 'contact_support' || status >= 500 };
    },
    /** Exponential back-off with bounded jitter for automatic retries (never more than 5 tries, never above 30 s). */
    backoff(attempt, { baseMs = 500, capMs = 30000, jitter = 0.25, rnd = Math.random } = {}) { if (!Number.isInteger(attempt) || attempt < 0) return { retry: false, delayMs: 0 }; if (attempt >= 5) return { retry: false, delayMs: 0, reason: 'attempts_exhausted' }; const raw = Math.min(capMs, baseMs * 2 ** attempt); const spread = raw * jitter; return { retry: true, delayMs: Math.round(raw - spread + rnd() * 2 * spread), attempt }; },
  }),
);
