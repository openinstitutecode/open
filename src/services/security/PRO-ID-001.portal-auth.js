import { defineService } from '../../kernel/define.js';
import { b64u, fromB64u, hmacB64u, safeEq } from '../../kernel/util.js';
import { unauthorized } from '../../kernel/errors.js';
import { createKeyStore } from '../../lib/oidc.js';

export function signJwt(claims, secret) {
  const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = b64u(JSON.stringify(claims));
  return `${h}.${p}.${hmacB64u(secret, `${h}.${p}`)}`;
}

export default defineService(
  {
    code: 'PRO-ID-001', key: 'portalAuth', name: 'Pre-Exam Authentication', status: 'built',
  },
  (ctx) => {
    const keystore = createKeyStore({ fetchImpl: (...a) => (ctx.fetchImpl || globalThis.fetch)(...a), now: () => ctx.clock.now() });
    return {
    /** Loads (or refreshes) the portal's signing keys from OIDC discovery or a JWKS URL. Old keys are kept if the refresh fails. */
    async refreshKeys() {
      const o = ctx.config.oidc; if (!o.issuer && !o.jwksUrl) return { configured: false };
      try { const n = await keystore.refresh({ issuer: o.issuer, jwksUrl: o.jwksUrl }); return { configured: true, keys: n }; }
      catch (e) { await ctx.svc.opsAlerts?.raise('jwks_refresh', 'portal', { error: String(e.message).slice(0, 200) }).catch(() => {}); throw e; }
    },
    keyStatus() { return { configured: !!(ctx.config.oidc.issuer || ctx.config.oidc.jwksUrl), keys: keystore.size, fetchedAt: keystore.fetchedAt || null, hs256: ctx.config.jwt.allowHs256 }; },
    /** Signature check only (no role, expiry or institution rules): for tokens that are not bearer credentials, such as an OIDC logout token. Returns the decoded header and claims. */
    verifySigned(token) {
      const m = /^([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(String(token || '')); if (!m) throw unauthorized('Malformed token');
      const [, h, p, s] = m; let header, claims; try { header = JSON.parse(fromB64u(h).toString()); claims = JSON.parse(fromB64u(p).toString()); } catch { throw unauthorized('Malformed token'); }
      if (header.alg === 'HS256') { if (!ctx.config.jwt.allowHs256) throw unauthorized('Shared-secret tokens are disabled'); if (![ctx.config.jwt.secret, ...(ctx.svc.b6SecretRotation?.candidates('jwt') || [])].some((sec) => safeEq(hmacB64u(sec, `${h}.${p}`), s))) throw unauthorized('Invalid token signature'); }
      else if (header.alg === 'RS256' || header.alg === 'ES256') { if (!keystore.verify(header, `${h}.${p}`, s)) throw unauthorized('Invalid token signature'); }
      else throw unauthorized('Unsupported token algorithm');
      return { header, claims };
    },
    /** Verify a bearer token and return a normalised principal. Rejects alg=none and any non-HS256 algorithm. */
    authenticate(authorizationHeader) {
      const m = /^Bearer\s+([\w-]+\.[\w-]+\.[\w-]+)$/.exec(authorizationHeader || '');
      if (!m) throw unauthorized('Missing bearer token');
      const [h, p, s] = m[1].split('.');
      let header, claims;
      try { header = JSON.parse(fromB64u(h).toString()); claims = JSON.parse(fromB64u(p).toString()); } catch { throw unauthorized('Malformed token'); }
      if (header.alg === 'HS256') {
        if (!ctx.config.jwt.allowHs256) throw unauthorized('Shared-secret tokens are disabled');
        if (![ctx.config.jwt.secret, ...(ctx.svc.b6SecretRotation?.candidates('jwt') || [])].some((sec) => safeEq(hmacB64u(sec, `${h}.${p}`), s))) throw unauthorized('Invalid token signature');
      } else if (header.alg === 'RS256' || header.alg === 'ES256') {
        if (!keystore.verify(header, `${h}.${p}`, s)) throw unauthorized('Invalid token signature');
      } else throw unauthorized('Unsupported token algorithm');
      const now = ctx.clock.now() / 1000;
      const leeway = ctx.config.jwt.leewaySec;
      if (typeof claims.exp !== 'number' || now > claims.exp + leeway) throw unauthorized('Token expired', 'token_expired');
      if (typeof claims.nbf === 'number' && now + leeway < claims.nbf) throw unauthorized('Token not yet valid');
      if (ctx.config.jwt.issuer && claims.iss !== ctx.config.jwt.issuer) throw unauthorized('Unexpected token issuer');
      if (ctx.config.jwt.audience) {
        const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
        if (!aud.includes(ctx.config.jwt.audience)) throw unauthorized('Unexpected token audience');
      }
      if (!claims.sub || !claims.inst) throw unauthorized('Token missing required claims');
      const roles = [].concat(claims[ctx.config.jwt.roleClaim] || claims.role || claims.roles || []).filter(Boolean);
      if (!roles.length) throw unauthorized('Token carries no role');
      const principal = {
        userRef: String(claims.sub), roles, inst: String(claims.inst),
        studentRef: roles.includes('candidate') ? String(claims.student_ref || claims.sub) : null,
        mfa: Array.isArray(claims.amr) && claims.amr.includes('mfa'),
        jti: claims.jti ? String(claims.jti) : null, sid: claims.sid ? String(claims.sid).slice(0, 200) : null, iat: typeof claims.iat === 'number' ? claims.iat : null, exp: claims.exp, mfaAt: typeof claims.auth_time === 'number' ? claims.auth_time : (typeof claims.iat === 'number' ? claims.iat : null),
      };
      if (principal.inst !== ctx.config.institutionId) throw unauthorized('Token is for another institution');
      return principal;
    },
    /** Development/testing helper; production tokens are minted by the portal. */
    issue(claims, ttlSec = 3600) {
      const iat = Math.floor(ctx.clock.now() / 1000);
      return signJwt({ iat, exp: iat + ttlSec, inst: ctx.config.institutionId, ...claims }, ctx.config.jwt.secret);
    },
  };
  },
);
