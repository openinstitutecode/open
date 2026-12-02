import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-B7-AUT-020', key: 'b7CookiePolicy', name: 'Secure Cookie Configuration', status: 'built' },
  () => ({
    /** The only way this system should ever build a cookie, should one be needed: Secure, HttpOnly, SameSite=Strict, host-locked (__Host- prefix, Path=/, no Domain), bounded lifetime. */
    build(name, value, { maxAgeSec = 3600 } = {}) {
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(name)) throw badRequest('bad cookie name'); if (!/^[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]*$/.test(String(value))) throw badRequest('cookie value contains forbidden characters'); if (!Number.isInteger(maxAgeSec) || maxAgeSec < 1 || maxAgeSec > 86400) throw badRequest('maxAgeSec must be 1 to 86400');
      return `__Host-${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}`;
    },
    /** Audits a Set-Cookie header value. */
    validate(header) {
      const parts = String(header).split(';').map((s) => s.trim()); const [nv, ...attrs] = parts; const name = nv.split('=')[0]; const a = Object.fromEntries(attrs.map((x) => { const [k, ...v] = x.split('='); return [k.toLowerCase(), v.join('=') || true]; })); const p = [];
      if (!a.secure) p.push('missing Secure'); if (!a.httponly) p.push('missing HttpOnly'); if (!['strict', 'lax'].includes(String(a.samesite || '').toLowerCase())) p.push('SameSite must be Strict or Lax'); else if (String(a.samesite).toLowerCase() === 'lax') p.push('SameSite=Lax is weaker than Strict (warning)');
      if (a.domain) p.push('Domain attribute makes the cookie visible to subdomains'); if (a.path !== '/') p.push('Path should be /'); if (!name.startsWith('__Host-')) p.push('name should use the __Host- prefix'); if (!a['max-age'] && !a.expires) p.push('no lifetime: session cookie lives until the browser closes'); return { ok: p.filter((x) => !/warning/.test(x)).length === 0, problems: p };
    },
  }),
);
