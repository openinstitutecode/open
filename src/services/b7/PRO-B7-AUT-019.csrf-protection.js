import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { need, projectRoot } from './_util.js';

const STATE_CHANGING = ['POST', 'PUT', 'PATCH', 'DELETE'];

export default defineService(
  { code: 'PRO-B7-AUT-019', key: 'b7Csrf', name: 'CSRF Protection', status: 'built' },
  (ctx) => ({
    /** Defence in depth for a bearer-header API. A browser cannot add an Authorization header from another site, so cookies are never the credential; this additionally refuses state-changing requests that carry cookies without a bearer credential, and cross-site requests that browsers label via Sec-Fetch-Site or Origin. */
    check({ method, headers }) {
      if (!STATE_CHANGING.includes(String(method).toUpperCase())) return { ok: true, reason: 'safe_method' }; const h = (k) => headers[k] || headers[k.toLowerCase()]; const hasBearer = /^Bearer\s+\S+/i.test(h('authorization') || '') || !!h('x-session-token');
      if (h('cookie') && !hasBearer) throw forbidden('Cookie-authenticated state-changing request refused', 'csrf_cookie_only'); const site = h('sec-fetch-site'); if (site === 'cross-site' && !hasBearer) throw forbidden('Cross-site request without credentials', 'csrf_cross_site');
      const origin = h('origin'); if (origin && !hasBearer) { const allowed = ctx.svc.b6SafeRedirect.allowedOrigins(); if (!allowed.has(origin)) throw forbidden('Origin not allowed', 'csrf_origin'); } return { ok: true, reason: hasBearer ? 'bearer_credential' : 'no_ambient_credentials' };
    },
    /** Source assertion: nothing in src sets a cookie. If this ever fails, CSRF protection stops being "not applicable" and needs tokens. */
    scanSource(dir = path.join(projectRoot(), 'src')) { const hits = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.js') && !/PRO-B7-AUT-(019|020)/.test(e.name)) { const t = fs.readFileSync(p, 'utf8'); if (/set-cookie/i.test(t) || /\bdocument\.cookie\b/.test(t)) hits.push(path.relative(projectRoot(), p)); } } }; walk(dir); return { setsCookies: hits.length > 0, files: hits }; },
    assessment(principal) { need(ctx, principal, 'security.manage'); const s = this.scanSource(); return { applicable: s.setsCookies, reason: s.setsCookies ? 'Cookies are set: add anti-CSRF tokens.' : 'Credentials are carried only in the Authorization and x-session-token headers; no cookie is issued.', files: s.files }; },
  }),
);
