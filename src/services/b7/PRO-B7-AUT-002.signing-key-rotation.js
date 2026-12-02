import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { need, put, rows, nowIso } from './_util.js';

const thumb = (jwk) => crypto.createHash('sha256').update(JSON.stringify(jwk.kty === 'RSA' ? { e: jwk.e, kty: jwk.kty, n: jwk.n } : { crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y })).digest('base64url').slice(0, 22);

export default defineService(
  { code: 'PRO-B7-AUT-002', key: 'b7SigningKeyRotation', name: 'Signing-Key Rotation Tracking', status: 'blackbox', limitations: 'Snapshot, diff and rollover-safety rules are tested with JWKS documents built in the test. NOT run against a real identity provider rotating its keys, so its rollover timing (how long old keys stay published) is unobserved.' },
  (ctx) => ({
    summarise(jwks) { return (jwks?.keys || []).filter((k) => !k.use || k.use === 'sig').map((k) => ({ kid: k.kid || null, kty: k.kty, alg: k.alg || null, thumbprint: thumb(k) })); },
    /** Records the provider's published keys and compares with the last snapshot. A kid that disappears at once is a rollover risk: tokens signed with it that are still valid will start failing. */
    async observe(issuer, jwks, { maxTokenLifetimeSec = 3600 } = {}) {
      const now = this.summarise(jwks); const prevRow = (await rows(ctx, 'SELECT kids,at FROM b7_jwks_snapshots WHERE issuer=$1 ORDER BY at DESC LIMIT 1', [issuer]))[0]; const prev = prevRow ? JSON.parse(prevRow.kids) : null;
      await put(ctx, 'b7_jwks_snapshots', { issuer: String(issuer).slice(0, 200), kids: now, at: nowIso(ctx) }); if (!prev) return { first: true, keys: now.length, added: now.map((k) => k.kid), removed: [], risks: [] };
      const a = new Set(now.map((k) => k.kid)), b = new Set(prev.map((k) => k.kid)); const added = [...a].filter((k) => !b.has(k)), removed = [...b].filter((k) => !a.has(k)); const risks = []; const ageSec = (ctx.clock.now() - Date.parse(prevRow.at)) / 1000;
      if (removed.length && ageSec < maxTokenLifetimeSec) risks.push({ kind: 'key_removed_early', kids: removed, detail: `removed ${Math.round(ageSec)}s after last seen; tokens may still be valid for up to ${maxTokenLifetimeSec}s` }); if (removed.length && !added.length) risks.push({ kind: 'no_replacement', kids: removed, detail: 'a key was removed and no new key was published' });
      const changedMaterial = now.filter((k) => prev.find((p) => p.kid === k.kid && p.thumbprint !== k.thumbprint)).map((k) => k.kid); if (changedMaterial.length) risks.push({ kind: 'key_material_changed_under_same_kid', kids: changedMaterial, detail: 'a kid now maps to different key material' });
      return { first: false, keys: now.length, added, removed, risks }; },
    async history(principal, issuer) { need(ctx, principal, 'security.manage'); return rows(ctx, 'SELECT kids,at FROM b7_jwks_snapshots WHERE issuer=$1 ORDER BY at DESC LIMIT 20', [issuer]); },
  }),
);
