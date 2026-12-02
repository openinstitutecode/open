import { defineService } from '../../kernel/define.js';
import { safeEq, sha256 } from '../../kernel/util.js';

/** Absolute URL as the client requested it, without the fragment (SEB hashes the URL without "#..."). */
export const urlForHash = (url) => String(url).split('#')[0];

/** SEB header value = SHA-256 hex( absoluteRequestURL + key ). */
export const expectedHeader = (absoluteUrl, keyHex) => sha256(urlForHash(absoluteUrl) + keyHex.toLowerCase());

export default defineService(
  { code: 'PRO-SEB-004', key: 'keyVerification', name: 'Browser Exam Key Verification', status: 'built' },
  () => ({
    /**
     * Validates the X-SafeExamBrowser-RequestHash (Browser Exam Key) and X-SafeExamBrowser-ConfigKeyHash headers
     * against each registered key for the requested URL.
     * keys: [{id, kind:'browser_exam_key'|'config_key', keyHex, status}]
     * Returns every key that matched so PRO-SEB-016 can judge obsolete/revoked configurations.
     */
    verify({ absoluteUrl, headers, keys }) {
      const bekHeader = headers['x-safeexambrowser-requesthash'];
      const cfgHeader = headers['x-safeexambrowser-configkeyhash'];
      const matches = [];
      for (const k of keys) {
        const header = k.kind === 'browser_exam_key' ? bekHeader : cfgHeader;
        if (typeof header !== 'string' || header.length !== 64) continue;
        if (safeEq(expectedHeader(absoluteUrl, k.keyHex), header.toLowerCase())) matches.push({ id: k.id, kind: k.kind, status: k.status });
      }
      return {
        presented: { browserExamKey: typeof bekHeader === 'string', configKey: typeof cfgHeader === 'string' },
        matches,
      };
    },
  }),
);
