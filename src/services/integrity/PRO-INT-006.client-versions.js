import { defineService } from '../../kernel/define.js';
import { cmpVersion, pj } from '../../kernel/util.js';

export const DEFAULT_MIN = { chrome: '110', edge: '110', firefox: '110', safari: '16', seb: null };

export function parseBrowser(ua = '') {
  let m;
  if ((m = /\bEdg\/(\d+(?:\.\d+)*)/.exec(ua))) return { name: 'edge', version: m[1] };
  if ((m = /\bChrome\/(\d+(?:\.\d+)*)/.exec(ua))) return { name: 'chrome', version: m[1] };
  if ((m = /\bFirefox\/(\d+(?:\.\d+)*)/.exec(ua))) return { name: 'firefox', version: m[1] };
  if ((m = /\bVersion\/(\d+(?:\.\d+)*).*Safari\//.exec(ua))) return { name: 'safari', version: m[1] };
  return { name: 'unknown', version: null };
}

export default defineService(
  { code: 'PRO-INT-006', key: 'clientVersions', name: 'Client Version Verification', status: 'built' },
  () => ({
    /** Parses the User-Agent (server-observed, not a client claim object) and compares with policy minimums. */
    evaluate(userAgent, settings) {
      const b = parseBrowser(userAgent);
      const min = { ...DEFAULT_MIN, ...(settings.integrity?.minBrowser || {}) };
      if (b.name === 'unknown') return { ok: false, browser: b, reason: 'unrecognised_browser' };
      const need = min[b.name];
      if (need && cmpVersion(b.version, need) < 0) return { ok: false, browser: b, reason: 'browser_too_old', detail: `${b.name} ${b.version} < ${need}` };
      return { ok: true, browser: b };
    },
  }),
);
