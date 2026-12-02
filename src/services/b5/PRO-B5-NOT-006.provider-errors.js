import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-B5-NOT-006', key: 'b5NotifProviderErrors', name: 'Provider Error Normalization', status: 'built' },
  () => ({
    /** Provider-specific failures become a stable { code, retryable } so retry/fallback policy never parses vendor text. */
    normalize(err) {
      const m = String(err?.message || err || ''); const t = (code, retryable) => ({ code, retryable });
      if (/no[_ ]channel|no (contact|e-?mail|phone)|invalid (recipient|address)|mailbox|unknown user|not consented|bounce/i.test(m)) return t('invalid_recipient', false);
      if (/HTTP 40[13]|auth/i.test(m)) return t('provider_auth', false);
      if (/HTTP 429|rate/i.test(m)) return t('provider_rate_limited', true);
      if (/HTTP 5\d\d|unavailable/i.test(m)) return t('provider_unavailable', true);
      if (/timeout|timed out|aborted/i.test(m)) return t('timeout', true);
      if (/ECONNREFUSED|ENOTFOUND|ECONNRESET|EAI_AGAIN|socket/i.test(m)) return t('unreachable', true);
      if (/HTTP 4\d\d/.test(m)) return t('rejected', false);
      return t('unknown', true);
    },
  }),
);
