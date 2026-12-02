import { defineService } from '../../kernel/define.js';
import { b64u, fromB64u, hmacB64u, safeEq } from '../../kernel/util.js';
import { badRequest, unauthorized } from '../../kernel/errors.js';

const MAX_TTL_SEC = 300;

export default defineService(
  { code: 'PRO-SEC-003', key: 'mediaCredentials', name: 'Short-Lived Media Credentials', status: 'built' },
  (ctx) => ({
    /**
     * Mints a credential scoped to ONE resource and ONE action, bound to the requesting user, expiring in ≤ 5 minutes.
     * It is issued only after the normal RBAC check by the caller; the media/evidence endpoint re-verifies scope,
     * subject and expiry, so a leaked URL is useless for any other evidence, user or later time.
     */
    issue(principal, { resource, action, ttlSec = 60 }) {
      if (!resource || !action) throw badRequest('resource and action required');
      const ttl = Math.min(MAX_TTL_SEC, Math.max(5, ttlSec));
      const body = b64u(JSON.stringify({ r: resource, a: action, u: principal.userRef, x: ctx.clock.now() + ttl * 1000 }));
      return { credential: `${body}.${hmacB64u(ctx.config.tokenSecret, 'media|' + body)}`, expiresInSec: ttl };
    },
    verify(credential, { resource, action, userRef }) {
      const [body, sig] = String(credential || '').split('.');
      if (!body || !sig || !safeEq(hmacB64u(ctx.config.tokenSecret, 'media|' + body), sig)) throw unauthorized('Invalid media credential', 'bad_media_credential');
      const c = JSON.parse(fromB64u(body).toString());
      if (ctx.clock.now() > c.x) throw unauthorized('Media credential expired', 'media_credential_expired');
      if (c.r !== resource || c.a !== action) throw unauthorized('Media credential is for a different resource', 'media_credential_scope');
      if (userRef && c.u !== userRef) throw unauthorized('Media credential belongs to another user', 'media_credential_subject');
      return c;
    },
  }),
);
