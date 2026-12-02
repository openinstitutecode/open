// OIDC discovery + JWKS cache and RS256/ES256 verification with node:crypto only (PRO-ID-001).
import crypto from 'node:crypto';
import { fromB64u } from '../kernel/util.js';

export function createKeyStore({ fetchImpl = globalThis.fetch, now = () => Date.now() } = {}) {
  const keys = new Map(); let fetchedAt = 0;
  return {
    get size() { return keys.size; }, get fetchedAt() { return fetchedAt; },
    /** issuer (discovery) or a direct jwks_uri. Keeps old keys if the refresh fails (an IdP outage must not lock everyone out). */
    async refresh({ issuer, jwksUrl }) {
      let uri = jwksUrl;
      if (!uri) { const d = await fetchImpl(issuer.replace(/\/$/, '') + '/.well-known/openid-configuration'); if (!d.ok) throw new Error('discovery HTTP ' + d.status); const doc = await d.json(); if (issuer && doc.issuer && doc.issuer.replace(/\/$/, '') !== issuer.replace(/\/$/, '')) throw new Error('issuer mismatch in discovery document'); uri = doc.jwks_uri; }
      const r = await fetchImpl(uri); if (!r.ok) throw new Error('jwks HTTP ' + r.status); const { keys: list } = await r.json();
      const next = new Map(); for (const jwk of list || []) { if (jwk.use && jwk.use !== 'sig') continue; if (!['RSA', 'EC'].includes(jwk.kty)) continue; try { next.set(jwk.kid || 'default:' + jwk.kty, { jwk, key: crypto.createPublicKey({ key: jwk, format: 'jwk' }) }); } catch { /* skip unusable key */ } }
      if (!next.size) throw new Error('JWKS contained no usable signing keys');
      keys.clear(); for (const [k, v] of next) keys.set(k, v); fetchedAt = now(); return keys.size;
    },
    /** Verifies the signature only; claims (exp, iss, aud) are checked by the caller. */
    verify(header, signingInput, sigB64u) {
      if (!['RS256', 'ES256'].includes(header.alg)) return false;
      const entry = header.kid ? keys.get(header.kid) : keys.size === 1 ? [...keys.values()][0] : null; if (!entry) return false;
      const { jwk } = entry; if ((header.alg === 'RS256') !== (jwk.kty === 'RSA')) return false; // algorithm confusion guard
      const opts = header.alg === 'ES256' ? { key: entry.key, dsaEncoding: 'ieee-p1363' } : entry.key;
      return crypto.verify('sha256', Buffer.from(signingInput), opts, fromB64u(sigB64u));
    },
  };
}
