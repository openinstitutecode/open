import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-B6-SEC-006', key: 'b6SafeRedirect', name: 'Safe Redirect Validation', status: 'built' },
  (ctx) => ({
    allowedOrigins() { const c = ctx.config; const set = new Set(); for (const u of [c.publicBaseUrl, ...(process.env.PROCTOR_REDIRECT_ALLOW || '').split(',')]) { try { if (u) set.add(new URL(u.trim()).origin); } catch { /* ignore */ } } return set; },
    /** Returns a safe absolute or relative target, or the fallback. Relative targets must be single-slash paths (no "//host", no backslashes, no control characters, no scheme). */
    resolve(target, fallback = '/') {
      const t = String(target ?? ''); if (!t || t.length > 2000 || /[\u0000-\u001f\u007f\\]/.test(t)) return { url: fallback, safe: false, reason: 'invalid_characters' };
      if (t.startsWith('/') && !t.startsWith('//')) return { url: t, safe: true }; if (/^\/\//.test(t)) return { url: fallback, safe: false, reason: 'protocol_relative' };
      let u; try { u = new URL(t); } catch { return { url: fallback, safe: false, reason: 'not_a_url' }; } if (!['https:', 'http:'].includes(u.protocol)) return { url: fallback, safe: false, reason: 'scheme' }; if (u.username || u.password) return { url: fallback, safe: false, reason: 'userinfo' };
      return this.allowedOrigins().has(u.origin) ? { url: u.toString(), safe: true } : { url: fallback, safe: false, reason: 'origin_not_allowed' };
    },
  }),
);
