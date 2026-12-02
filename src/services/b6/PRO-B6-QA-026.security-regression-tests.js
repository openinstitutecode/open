import { defineService } from '../../kernel/define.js';
import { b64u } from '../../kernel/util.js';
import { isolatedContext } from './_scenario.js';
import { need, recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B6-QA-026', key: 'b6QaSecurityRegression', name: 'Security Regression Tests', status: 'built' },
  (ctx) => ({
    /** Every attack class this platform has had to defend against, as an executable check against a fresh context. A new vulnerability fixed in future adds a case here so it cannot return silently. */
    cases() {
      const refuse = async (fn) => { try { await fn(); return false; } catch { return true; } };
      return [
        { id: 'jwt_alg_none', run: (c) => refuse(async () => { const h = b64u(JSON.stringify({ alg: 'none', typ: 'JWT' })); const p = b64u(JSON.stringify({ sub: 'x', role: 'admin', exp: 4102444800 })); c.svc.portalAuth.authenticate(`Bearer ${h}.${p}.`); }) },
        { id: 'jwt_wrong_secret', run: (c) => refuse(async () => { const { createHmac } = await import('node:crypto'); const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' })); const p = b64u(JSON.stringify({ sub: 'x', role: 'admin', exp: 4102444800 })); c.svc.portalAuth.authenticate(`Bearer ${h}.${p}.${createHmac('sha256', 'wrong'.repeat(10)).update(`${h}.${p}`).digest('base64url')}`); }) },
        { id: 'jwt_expired', run: (c) => refuse(async () => c.svc.portalAuth.authenticate(`Bearer ${c.svc.portalAuth.issue({ sub: 'x', role: 'admin' }, -60)}`)) },
        { id: 'jwt_tampered_role', run: (c) => refuse(async () => { const t = c.svc.portalAuth.issue({ sub: 'x', role: 'candidate' }).split('.'); t[1] = b64u(JSON.stringify({ sub: 'x', role: 'admin', exp: 4102444800 })); c.svc.portalAuth.authenticate(`Bearer ${t.join('.')}`); }) },
        { id: 'prototype_pollution', run: (c) => refuse(async () => c.svc.b6SafeParse.parse('{"__proto__":{"admin":true}}')) },
        { id: 'path_traversal', run: (c) => refuse(async () => c.svc.b6PathGuard.resolveInside('/tmp/evidence', '../../etc/passwd')) },
        { id: 'path_nul_byte', run: (c) => refuse(async () => c.svc.b6PathGuard.resolveInside('/tmp/evidence', 'a\0b')) },
        { id: 'open_redirect', run: async (c) => !c.svc.b6SafeRedirect.resolve('//evil.example/x').safe && !c.svc.b6SafeRedirect.resolve('https://evil.example').safe && !c.svc.b6SafeRedirect.resolve('/\\evil.example').safe },
        { id: 'ssrf_metadata_address', run: (c) => refuse(async () => c.svc.b6Ssrf.assertSafe('http://169.254.169.254/latest/meta-data')) },
        { id: 'ssrf_unlisted_host', run: (c) => refuse(async () => c.svc.b6Ssrf.assertSafe('https://attacker.example/')) },
        { id: 'sql_readonly_blocks_write', run: (c) => refuse(async () => c.svc.b6ReadWriteSeparation.assertAllowed('reporting', 'DELETE FROM proctoring_events')) },
        { id: 'sql_readonly_blocks_stacked', run: (c) => refuse(async () => c.svc.b6ReadWriteSeparation.assertAllowed('reporting', 'SELECT 1; DROP TABLE x')) },
        { id: 'candidate_cannot_use_admin_permission', run: async (c) => !c.svc.rbac.hasPermission({ userRef: 'c', roles: ['candidate'] }, 'security.manage') },
        { id: 'service_token_cannot_be_admin', run: async (c) => !c.svc.rbac.hasPermission({ userRef: 's', roles: ['service'] }, 'breakglass.approve') },
        { id: 'webhook_bad_signature', run: (c) => refuse(async () => c.svc.webhooks.verifyInbound('t=1,v1=00', '{}')) },
        { id: 'secret_not_in_diagnostics', run: async (c) => { const t = JSON.stringify(c.svc.b6ClientSecrets.publicConfig()); return !c.svc.b6ClientSecrets.secretValues().some((s) => t.includes(s)); } },
        { id: 'revoked_token_refused', run: (c) => refuse(async () => { await c.svc.b6TokenRevocation.revokeJti({ userRef: 'a', roles: ['admin'], inst: 'measur', mfa: true }, 'jti-r', 'x'); await c.svc.b6TokenRevocation.assertActive({ userRef: 'u', roles: ['admin'], jti: 'jti-r', iat: 1 }); }) },
        { id: 'evidence_quarantine_signature', run: async (c) => { const r = c.svc.b6Quarantine.inspect(Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'), 'image/jpeg'); return r.hold.includes('antivirus_test_signature'); } },
      ];
    },
    async run(principal) {
      need(ctx, principal, 'qa.verify'); const iso = await isolatedContext(); const out = []; try {
        const host = new URL('https://x.example'); iso.ctx.config.channels = { ...(iso.ctx.config.channels || {}), contactUrl: `${host.origin}/c/{ref}` }; for (const t of this.cases()) { let ok = false; let error = null; try { ok = await t.run(iso.ctx); } catch (e) { error = String(e.message).slice(0, 100); } out.push({ id: t.id, ok, error }); }
      } finally { await iso.close(); } await recordRun(ctx, 'qa.security_regression', out.filter((o) => !o.ok).map((o) => ({ kind: 'regression', detail: o.id })), principal.userRef); return { ok: out.every((o) => o.ok), total: out.length, failed: out.filter((o) => !o.ok), results: out };
    },
  }),
);
