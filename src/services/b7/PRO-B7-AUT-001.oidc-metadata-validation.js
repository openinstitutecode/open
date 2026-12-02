import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';

const isHttps = (u) => { try { return new URL(u).protocol === 'https:'; } catch { return false; } };
const isLocal = (u) => { try { const h = new URL(u).hostname; return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(h); } catch { return false; } };

export default defineService(
  { code: 'PRO-B7-AUT-001', key: 'b7OidcMetadata', name: 'OIDC Metadata Validation', status: 'built' },
  () => ({
    /** Validates an OpenID Provider discovery document against OIDC Discovery 1.0 §3 and this system's needs. `expectedIssuer` is the URL the document was fetched from. Returns every problem, not just the first. */
    validate(doc, expectedIssuer, { allowInsecureLocalhost = false } = {}) {
      const problems = []; const add = (code, message, level = 'error') => problems.push({ code, message, level });
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { ok: false, problems: [{ code: 'not_object', message: 'discovery document is not a JSON object', level: 'error' }] };
      const secure = (u) => isHttps(u) || (allowInsecureLocalhost && isLocal(u));
      if (typeof doc.issuer !== 'string' || !doc.issuer) add('issuer_missing', 'issuer is required'); else { if (!secure(doc.issuer)) add('issuer_not_https', 'issuer must be an https URL'); if (expectedIssuer && doc.issuer.replace(/\/$/, '') !== String(expectedIssuer).replace(/\/$/, '')) add('issuer_mismatch', `issuer "${doc.issuer}" differs from the URL it was retrieved from`); if (/[?#]/.test(doc.issuer)) add('issuer_has_query', 'issuer must not contain a query or fragment'); }
      for (const f of ['authorization_endpoint', 'token_endpoint', 'jwks_uri']) { if (typeof doc[f] !== 'string') add(`${f}_missing`, `${f} is required`); else if (!secure(doc[f])) add(`${f}_not_https`, `${f} must be https`); }
      const algs = doc.id_token_signing_alg_values_supported; if (!Array.isArray(algs) || !algs.length) add('signing_algs_missing', 'id_token_signing_alg_values_supported is required'); else { if (algs.includes('none')) add('alg_none_advertised', 'provider advertises alg "none"', 'warn'); if (!algs.some((a) => ['RS256', 'ES256'].includes(a))) add('no_supported_alg', 'provider offers neither RS256 nor ES256, the algorithms this service verifies'); }
      if (!Array.isArray(doc.response_types_supported) || !doc.response_types_supported.includes('code')) add('code_flow_missing', 'authorization code flow (response_type "code") is not advertised'); if (Array.isArray(doc.code_challenge_methods_supported) && !doc.code_challenge_methods_supported.includes('S256')) add('pkce_s256_missing', 'PKCE S256 is not advertised', 'warn'); if (!Array.isArray(doc.subject_types_supported)) add('subject_types_missing', 'subject_types_supported is required by the specification', 'warn');
      return { ok: !problems.some((p) => p.level === 'error'), problems, usable: { issuer: doc.issuer, authorizationEndpoint: doc.authorization_endpoint, tokenEndpoint: doc.token_endpoint, jwksUri: doc.jwks_uri, userinfoEndpoint: doc.userinfo_endpoint || null, pkceS256: Array.isArray(doc.code_challenge_methods_supported) ? doc.code_challenge_methods_supported.includes('S256') : null } };
    },
    require(doc, expectedIssuer, opts) { const r = this.validate(doc, expectedIssuer, opts); if (!r.ok) throw badRequest('OIDC discovery document is not acceptable', r.problems.filter((p) => p.level === 'error')); return r; },
  }),
);
