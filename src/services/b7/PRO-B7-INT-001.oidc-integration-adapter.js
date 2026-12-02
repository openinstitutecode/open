import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest, unauthorized } from '../../kernel/errors.js';
import { b64u, fromB64u } from '../../kernel/util.js';
import { createKeyStore } from '../../lib/oidc.js';

export const PENDING_TTL_MS = 10 * 60 * 1000, SKEW_SEC = 120;
const rand = (n = 32) => crypto.randomBytes(n).toString('base64url');

export default defineService(
  { code: 'PRO-B7-INT-001', key: 'b7OidcAdapter', name: 'OIDC Integration Adapter', status: 'blackbox', limitations: 'The whole authorization-code + PKCE protocol (discovery, redirect URL, state and nonce, token exchange, ID-token signature and claim validation, claim-to-role mapping) is tested against an identity provider written in the test. It was NOT run against a real provider (Azure AD, Google Workspace, Keycloak): provider-specific claim shapes, consent screens, clock behaviour and key rotation timing are untested.' },
  (ctx) => {
    const pending = (ctx.b7OidcPending ||= new Map());
    const prune = () => { const now = ctx.clock.now(); for (const [k, v] of pending) if (now - v.at > PENDING_TTL_MS) pending.delete(k); };
    return {
      async discover(issuer, { fetchImpl = ctx.fetchImpl || globalThis.fetch, allowInsecureLocalhost = false } = {}) {
        const res = await fetchImpl(`${String(issuer).replace(/\/$/, '')}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(8000) }); if (!res.ok) throw badRequest(`discovery failed: HTTP ${res.status}`);
        const v = ctx.svc.b7OidcMetadata.require(await res.json(), issuer, { allowInsecureLocalhost }); return v.usable;
      },
      /** Step 1: a redirect URL carrying state (CSRF), nonce (replay) and a PKCE challenge. The verifier never leaves the server. */
      begin(meta, { clientId, redirectUri, scope = 'openid profile email', loginHint = null }) {
        if (!clientId || !redirectUri) throw badRequest('clientId and redirectUri are required'); prune(); const state = rand(24), nonce = rand(24), verifier = rand(48); const challenge = b64u(crypto.createHash('sha256').update(verifier).digest());
        pending.set(state, { nonce, verifier, redirectUri, clientId, issuer: meta.issuer, at: ctx.clock.now() });
        const u = new URL(meta.authorizationEndpoint); for (const [k, v] of Object.entries({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, scope, state, nonce, code_challenge: challenge, code_challenge_method: 'S256', ...(loginHint ? { login_hint: loginHint } : {}) })) u.searchParams.set(k, v);
        return { url: u.toString(), state };
      },
      /** Step 2: returns the pending login for this state exactly once (a replayed callback finds nothing). */
      take(state) { prune(); const p = pending.get(String(state)); if (!p) throw unauthorized('Unknown or expired login attempt', 'oidc_state_unknown'); pending.delete(String(state)); return p; },
      async exchange(meta, p, code, { clientSecret = null, fetchImpl = ctx.fetchImpl || globalThis.fetch } = {}) {
        const body = new URLSearchParams({ grant_type: 'authorization_code', code: String(code), redirect_uri: p.redirectUri, client_id: p.clientId, code_verifier: p.verifier, ...(clientSecret ? { client_secret: clientSecret } : {}) });
        const res = await fetchImpl(meta.tokenEndpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(8000) }); const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.id_token) throw unauthorized(`Token endpoint refused the code${json.error ? `: ${String(json.error).slice(0, 60)}` : ''}`, 'oidc_exchange_failed'); return json;
      },
      /** Step 3: signature against the provider's keys, then every claim OIDC Core §3.1.3.7 requires. */
      async validateIdToken(idToken, meta, { clientId, nonce, fetchImpl = ctx.fetchImpl || globalThis.fetch }) {
        const parts = String(idToken).split('.'); if (parts.length !== 3) throw unauthorized('Malformed ID token', 'oidc_bad_token'); let header, claims; try { header = JSON.parse(fromB64u(parts[0]).toString()); claims = JSON.parse(fromB64u(parts[1]).toString()); } catch { throw unauthorized('Malformed ID token', 'oidc_bad_token'); }
        if (!['RS256', 'ES256'].includes(header.alg)) throw unauthorized('ID token algorithm not allowed', 'oidc_bad_alg'); const store = createKeyStore({ fetchImpl, now: () => ctx.clock.now() }); await store.refresh({ jwksUrl: meta.jwksUri });
        if (!store.verify(header, `${parts[0]}.${parts[1]}`, parts[2])) throw unauthorized('ID token signature invalid', 'oidc_bad_signature'); const now = Math.floor(ctx.clock.now() / 1000); const aud = [].concat(claims.aud || []);
        if (claims.iss !== meta.issuer) throw unauthorized('ID token issuer mismatch', 'oidc_bad_issuer'); if (!aud.includes(clientId)) throw unauthorized('ID token audience mismatch', 'oidc_bad_audience'); if (aud.length > 1 && claims.azp !== clientId) throw unauthorized('ID token authorised party mismatch', 'oidc_bad_azp');
        if (!Number.isFinite(claims.exp) || claims.exp + SKEW_SEC < now) throw unauthorized('ID token expired', 'oidc_expired'); if (Number.isFinite(claims.iat) && claims.iat - SKEW_SEC > now) throw unauthorized('ID token issued in the future', 'oidc_iat_future'); if (Number.isFinite(claims.nbf) && claims.nbf - SKEW_SEC > now) throw unauthorized('ID token not yet valid', 'oidc_nbf');
        if (nonce !== undefined && claims.nonce !== nonce) throw unauthorized('ID token nonce mismatch', 'oidc_bad_nonce'); if (!claims.sub) throw unauthorized('ID token has no subject', 'oidc_no_sub'); return claims;
      },
      /** Maps provider claims to a principal using the institution's mapping: { roleClaim, roles: { providerRole: proctorRole }, studentRefClaim, defaultRole }. Unmapped roles never become privileged. */
      mapPrincipal(claims, mapping = {}) {
        const provided = [].concat(claims[mapping.roleClaim || 'roles'] ?? []); const map = mapping.roles || {}; const ROLES = ['candidate', 'invigilator', 'supervisor', 'exam_officer', 'reviewer', 'support', 'registrar', 'admin'];
        const hit = provided.map((r) => map[r]).filter((r) => ROLES.includes(r)); const role = hit[0] || mapping.defaultRole || 'candidate'; if (role === 'service') throw badRequest('service role cannot be granted through sign-in');
        return { sub: String(claims.sub), role, student_ref: role === 'candidate' ? String(claims[mapping.studentRefClaim || 'student_ref'] || claims.sub) : undefined, amr: claims.amr || [], email: claims.email || null };
      },
      /** The whole callback in one call. Returns the principal; the caller issues the portal session token. */
      async complete({ meta, state, code, clientSecret = null, mapping = {}, fetchImpl }) {
        const p = this.take(state); const tokens = await this.exchange(meta, p, code, { clientSecret, fetchImpl }); const claims = await this.validateIdToken(tokens.id_token, meta, { clientId: p.clientId, nonce: p.nonce, fetchImpl }); return { principal: this.mapPrincipal(claims, mapping), claims: { sub: claims.sub, exp: claims.exp } };
      },
    };
  },
);
