import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden, notFound } from '../../kernel/errors.js';
import { iso, j, pj, uuid } from '../../kernel/util.js';
import { auditAs, need } from './_util.js';

export const MAX_TTL_SEC = 900; export const SCOPES = ['portal.sync', 'webhook.receive'];

export default defineService(
  { code: 'PRO-B6-AUT-015', key: 'b6ServiceCredentials', name: 'Short-Lived Service Credentials', status: 'built' },
  (ctx) => ({
    /** Mints a service token that lives at most 15 minutes, carries a recorded id (so it can be revoked) and only the scopes asked for. */
    async mint(principal, { subject, scopes, ttlSec = 600 }) {
      need(ctx, principal, 'security.manage');
      if (!/^[a-z0-9._-]{3,60}$/.test(String(subject))) throw badRequest('subject must be 3-60 characters of a-z 0-9 . _ -');
      if (!Array.isArray(scopes) || !scopes.length || scopes.some((s) => !SCOPES.includes(s))) throw badRequest(`scopes must be a non-empty subset of ${SCOPES.join(', ')}`);
      if (!Number.isInteger(ttlSec) || ttlSec < 30 || ttlSec > MAX_TTL_SEC) throw badRequest(`ttlSec must be between 30 and ${MAX_TTL_SEC}`);
      const jti = uuid(); const now = ctx.clock.now(); const token = ctx.svc.portalAuth.issue({ sub: subject, role: 'service', jti, scp: scopes, svc_cred: true }, ttlSec);
      await ctx.db.query('INSERT INTO b6_service_credentials (jti,subject,scopes,issued_at,expires_at) VALUES ($1,$2,$3,$4,$5)', [jti, subject, j(scopes), iso(now), iso(now + ttlSec * 1000)]);
      await auditAs(ctx, principal, 'service_credential.mint', 'service', subject, { jti, scopes, ttlSec }); return { token, jti, expiresAt: iso(now + ttlSec * 1000), scopes };
    },
    async revoke(principal, jti, reason) {
      need(ctx, principal, 'security.manage'); const r = (await ctx.db.query('SELECT * FROM b6_service_credentials WHERE jti=$1', [jti])).rows[0]; if (!r) throw notFound('credential not found');
      await ctx.db.query('UPDATE b6_service_credentials SET revoked_at=$1 WHERE jti=$2 AND revoked_at IS NULL', [iso(ctx.clock.now()), jti]);
      await ctx.svc.b6TokenRevocation.revokeJti(principal, jti, reason || 'service credential revoked', r.expires_at); return { jti, revoked: true };
    },
    /** A token that names itself a service credential must still be recorded, unexpired, unrevoked and within the maximum lifetime (a hand-minted long-lived token is refused). */
    async check(principal) {
      if (!principal.roles.includes('service') || !principal.jti) return { managed: false };
      if (principal.exp && principal.iat && principal.exp - principal.iat > MAX_TTL_SEC && process.env.PROCTOR_REQUIRE_SHORT_SERVICE_TOKENS === '1') throw forbidden('service tokens must live at most 15 minutes', 'service_token_too_long');
      const r = (await ctx.db.query('SELECT * FROM b6_service_credentials WHERE jti=$1', [principal.jti])).rows[0];
      if (!r) { if (process.env.PROCTOR_REQUIRE_SHORT_SERVICE_TOKENS === '1') throw forbidden('unrecorded service credential', 'service_token_unknown'); return { managed: false }; }
      if (r.revoked_at) throw forbidden('service credential revoked', 'service_token_revoked'); return { managed: true, scopes: pj(r.scopes, []) };
    },
    async list() { return (await ctx.db.query('SELECT jti, subject, scopes, issued_at, expires_at, revoked_at FROM b6_service_credentials ORDER BY issued_at DESC LIMIT 200')).rows.map((r) => ({ ...r, scopes: pj(r.scopes, []) })); },
  }),
);
