import { defineService } from '../../kernel/define.js';
import { b64u, fromB64u, hmacB64u, hmacHex, randomToken, safeEq } from '../../kernel/util.js';
import { unauthorized } from '../../kernel/errors.js';

const TTL_MS = 10 * 60 * 1000; // short-lived; refreshed by heartbeat

export default defineService(
  { code: 'PRO-INT-002', key: 'sessionToken', name: 'Session Integrity Token', status: 'built' },
  (ctx) => ({
    /**
     * Issues a token bound to (session, device, epoch). The per-token signing key (returned once, never inside the
     * token) lets the client sign each request (PRO-INT-010). Bumping sessions.token_epoch revokes all tokens.
     */
    issue(session, deviceId) {
      const jti = randomToken(12);
      const claims = { sid: session.id, did: deviceId, ep: Number(session.token_epoch), jti, exp: ctx.clock.now() + TTL_MS };
      const body = b64u(JSON.stringify(claims));
      const token = `${body}.${hmacB64u(ctx.config.tokenSecret, 'sess|' + body)}`;
      return { token, signingKey: this.signingKey(jti), expiresAt: claims.exp };
    },
    signingKey(jti) { return hmacHex(ctx.config.tokenSecret, 'reqkey|' + jti); },

    /** Verifies signature, expiry, epoch and returns claims. Throws 401 otherwise. */
    async verify(token) {
      const [body, sig] = String(token || '').split('.');
      if (!body || !sig || !safeEq(hmacB64u(ctx.config.tokenSecret, 'sess|' + body), sig)) throw unauthorized('Invalid session token', 'bad_session_token');
      let c;
      try { c = JSON.parse(fromB64u(body).toString()); } catch { throw unauthorized('Malformed session token', 'bad_session_token'); }
      if (ctx.clock.now() > c.exp) throw unauthorized('Session token expired', 'session_token_expired');
      const s = (await ctx.db.query('SELECT token_epoch, primary_device_id, state FROM proctoring_sessions WHERE id = $1', [c.sid])).rows[0];
      if (!s) throw unauthorized('Unknown session', 'bad_session_token');
      if (Number(s.token_epoch) !== c.ep) throw unauthorized('Session token revoked', 'session_token_revoked');
      return c;
    },

    /** Invalidate every outstanding token for this session (used on device replacement / lock / recovery). */
    async revokeAll(sessionId) {
      await ctx.db.query('UPDATE proctoring_sessions SET token_epoch = token_epoch + 1 WHERE id = $1', [sessionId]);
    },
  }),
);
