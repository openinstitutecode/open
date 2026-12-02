import { defineService } from '../../kernel/define.js';
import { str, lockdownOf } from './_lockdown.js';

/** Entry forms: "host", "*.domain" (subdomains only), "https://host/path*" (path prefix). No regular expressions: nothing here can be made to backtrack. */
export function matchEntry(u, entry) {
  const e = entry.trim().toLowerCase();
  if (/^https:\/\//.test(e)) {
    const star = e.endsWith('*');
    let want; try { want = new URL(star ? e.slice(0, -1) : e); } catch { return false; }
    if (u.protocol !== 'https:' || u.host !== want.host) return false;
    return star ? u.pathname.startsWith(want.pathname) : u.pathname === want.pathname || u.pathname === want.pathname.replace(/\/$/, '');
  }
  if (e.startsWith('*.')) return u.hostname.endsWith(e.slice(1)) && u.hostname.length > e.length - 1;
  return u.hostname === e || u.host === e;
}

export default defineService(
  { code: 'PRO-SEB-007', key: 'urlAllowlist', name: 'URL Allowlisting', status: 'blackbox',
    limitations: 'Allow-list decisions are server-side and tested; the browser guard cancels non-allow-listed links and fails closed if the server cannot be asked (tested in Chromium). Real Safe Exam Browser was not available, so SEB-side enforcement has not been run. The in-page guard (public/lockdown-client.js) runs in a real Chromium page and is tested there; the page cannot stop OS-level capture, other applications, or a user who disables scripts, so SEB or an OS control remains the backstop.', },
  (ctx) => ({
    decide(session, rawUrl) {
      str(rawUrl, 'url');
      let u; try { u = new URL(rawUrl); } catch { return { allowed: false, reason: 'unparseable_url' }; }
      if (u.protocol !== 'https:') return { allowed: false, reason: 'scheme_not_allowed', host: u.hostname };
      if (u.username || u.password) return { allowed: false, reason: 'credentials_in_url', host: u.hostname };
      const own = (() => { try { return new URL(ctx.config.publicBaseUrl).host; } catch { return null; } })();
      if (own && u.host === own) return { allowed: true, reason: 'own_service', host: u.hostname };
      const list = lockdownOf(session).urlAllowlist || [];
      const ip = /^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname) || u.hostname.startsWith('[');
      const hit = list.find((e) => matchEntry(u, e));
      if (ip && !list.some((e) => e.toLowerCase() === u.hostname || e.toLowerCase() === u.host)) return { allowed: false, reason: 'ip_literal_not_listed', host: u.hostname };
      return hit ? { allowed: true, reason: 'allowlisted', host: u.hostname, entry: hit } : { allowed: false, reason: 'not_allowlisted', host: u.hostname };
    },
    async evaluate(session, { url }) {
      const d = this.decide(session, url);
      if (!d.allowed) await ctx.record(session.id, { type: 'navigation_blocked', source: 'server:url-allowlist', payload: { host: d.host || null, reason: d.reason } });
      return d;
    },
  }),
);
