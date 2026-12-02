import { defineService } from '../../kernel/define.js';
import { badRequest, unauthorized } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';
import { auditAs, need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-AUT-018', key: 'b6TokenRevocation', name: 'Safe Logout and Invalidation', status: 'built' },
  (ctx) => {
    const cache = new Map(); let sweptAt = 0; // key -> { at, hit }
    const lookup = async (kind, value) => {
      const k = `${kind}:${value}`; const now = ctx.clock.now(); const c = cache.get(k); if (c && now - c.at < 3000) return c.hit;
      const r = (await ctx.db.query('SELECT revoked_at, expires_at FROM b6_revocations WHERE kind=$1 AND value=$2', [kind, value])).rows[0];
      const hit = r && Date.parse(r.expires_at) > now ? Date.parse(r.revoked_at) : null; cache.set(k, { at: now, hit });
      if (now - sweptAt > 60000) { sweptAt = now; for (const [kk, v] of cache) if (now - v.at > 60000) cache.delete(kk); } return hit;
    };
    const put = async (kind, value, reason, by, expiresAtMs) => {
      const now = ctx.clock.now(); await ctx.db.query('DELETE FROM b6_revocations WHERE kind=$1 AND value=$2', [kind, value]);
      await ctx.db.query('INSERT INTO b6_revocations (id,kind,value,reason,revoked_at,revoked_by,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [uuid(), kind, value, String(reason).slice(0, 200), iso(now), by, iso(expiresAtMs)]); cache.delete(`${kind}:${value}`);
    };
    return {
      /** Runs on every authenticated request. A token is refused when its id was revoked, when everything issued to its subject before a cut-off was revoked, or when it is a recorded service credential that was withdrawn. */
      async assertActive(principal) {
        if (principal.jti) { if (await lookup('jti', principal.jti)) throw unauthorized('Token has been revoked', 'token_revoked'); }
        const cut = await lookup('subject', principal.userRef); if (cut && (principal.iat === null || principal.iat * 1000 <= cut)) throw unauthorized('Session ended; sign in again', 'token_revoked');
        await ctx.svc.b9TokenRevocation?.assertSession(principal); // PRO-B9-AUT-004: the identity provider ended this sign-in session
        await ctx.svc.b6ServiceCredentials?.check(principal); await ctx.svc.b6BreakGlass?.refresh();
      },
      /** Internal (no principal): used by the back-channel logout handler, which is authenticated by the identity provider's signature, not by a user. */
      async system(kind, value, reason, by, expiresAtMs) { if (!['jti', 'subject'].includes(kind)) throw badRequest('kind must be jti or subject'); await put(kind, String(value), reason, by, expiresAtMs); },
      async revokeJti(principal, jti, reason, expiresAt) { if (!jti) throw badRequest('jti required'); await put('jti', jti, reason, principal.userRef, expiresAt ? Date.parse(expiresAt) : ctx.clock.now() + 86400000); await auditAs(ctx, principal, 'token.revoke', 'token', jti, { reason }); return { revoked: true }; },
      /** Logout: this token only, or with allDevices every token issued to the user up to now. Pairing and session tokens of an ended exam are separate and expire with their session. */
      async logout(principal, { allDevices = false } = {}) {
        const horizon = ctx.clock.now() + 24 * 3600000;
        if (allDevices || !principal.jti) { await put('subject', principal.userRef, 'logout', principal.userRef, horizon); await auditAs(ctx, principal, 'auth.logout', 'user', principal.userRef, { allDevices: true }); return { scope: 'all_tokens_issued_before_now' }; }
        await put('jti', principal.jti, 'logout', principal.userRef, principal.exp ? principal.exp * 1000 + 600000 : horizon); await auditAs(ctx, principal, 'auth.logout', 'user', principal.userRef, { allDevices: false }); return { scope: 'this_token' };
      },
      /** Administrator forced sign-out (suspected compromise): every token issued to the user so far is refused. */
      async forceLogout(principal, userRef, reason) { need(ctx, principal, 'security.manage'); if (!userRef) throw badRequest('userRef required'); await put('subject', String(userRef), reason || 'forced', principal.userRef, ctx.clock.now() + 24 * 3600000); await auditAs(ctx, principal, 'auth.force_logout', 'user', String(userRef), { reason }); return { userRef, tokensRevokedBefore: iso(ctx.clock.now()) }; },
      async purgeExpired() { const r = await ctx.db.query('DELETE FROM b6_revocations WHERE expires_at < $1', [iso(ctx.clock.now())]); return { purged: r.rowCount || 0 }; },
    };
  },
);
