import dns from 'node:dns/promises';
import net from 'node:net';
import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';

const v4Private = (ip) => { const [a, b] = ip.split('.').map(Number); return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224; };
export const isPrivateAddress = (ip) => { if (net.isIPv4(ip)) return v4Private(ip); const s = ip.toLowerCase(); if (s === '::1' || s === '::') return true; if (s.startsWith('::ffff:')) return v4Private(s.slice(7)); return /^(fc|fd|fe[89ab])/.test(s); };

export default defineService(
  { code: 'PRO-B6-SEC-005', key: 'b6Ssrf', name: 'SSRF Protection', status: 'built' },
  (ctx) => ({
    /** Allowed destinations come from configuration (portal, SMTP/SMS/contact URLs, video provider). A URL is accepted only if its host is allow-listed AND every address it resolves to is public (or the host is explicitly allowed to be private, for an on-premises portal). */
    allowList() { const c = ctx.config; const urls = [c.channels?.smsUrl, c.channels?.pagerUrl, c.channels?.contactUrl, c.channels?.helpdeskUrl, c.channels?.pullBaseUrl, c.oidc?.jwksUrl, c.oidc?.issuer, c.media?.external?.url, ...(process.env.PROCTOR_OUTBOUND_ALLOW || '').split(',')]; return new Set(urls.filter(Boolean).map((u) => { try { return new URL(String(u).replace(/\{ref\}/g, 'x')).hostname.toLowerCase(); } catch { return String(u).trim().toLowerCase(); } }).filter(Boolean)); },
    async assertSafe(rawUrl, { allowPrivateHosts = [] } = {}) {
      let u; try { u = new URL(String(rawUrl)); } catch { throw badRequest('not a valid URL'); } if (!['https:', 'http:'].includes(u.protocol)) throw forbidden('only http and https destinations are allowed', 'ssrf_scheme'); if (u.username || u.password) throw forbidden('credentials in URLs are not allowed', 'ssrf_userinfo');
      const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, ''); if (!this.allowList().has(host)) throw forbidden(`destination ${host} is not an approved outbound host`, 'ssrf_host_not_allowed');
      const addrs = net.isIP(host) ? [host] : (await (ctx.b6Resolve || ((h) => dns.lookup(h, { all: true }).then((a) => a.map((x) => x.address))))(host)); if (!addrs.length) throw forbidden('destination does not resolve', 'ssrf_unresolvable');
      for (const a of addrs) if (isPrivateAddress(a) && !allowPrivateHosts.includes(host) && process.env.PROCTOR_OUTBOUND_ALLOW_PRIVATE !== '1') throw forbidden('destination resolves to a private or reserved address', 'ssrf_private_address'); return { host, addresses: addrs };
    },
    /** Fetch that validates first and never follows redirects (a redirect could point somewhere that was not approved). */
    async fetch(url, init = {}) { await this.assertSafe(url); return (ctx.fetchImpl || globalThis.fetch)(url, { ...init, redirect: 'manual', signal: init.signal || AbortSignal.timeout(15000) }); },
  }),
);
