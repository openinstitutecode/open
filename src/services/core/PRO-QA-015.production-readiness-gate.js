import { defineService } from '../../kernel/define.js';
import fs from 'node:fs';

export default defineService(
  { code: 'PRO-QA-015', key: 'readinessGate', name: 'Production Readiness Gate', status: 'built' },
  (ctx) => ({
    /** Mechanical go/no-go from the running configuration and data. A "fail" must be fixed; a "warn" must be accepted by a named person. */
    async evaluate() {
      const c = ctx.config; const checks = [];
      const add = (id, level, ok, detail) => checks.push({ id, level, ok: !!ok, detail });
      const strong = (s) => typeof s === 'string' && s.length >= 32;
      add('jwt_secret', 'fail', strong(c.jwt.secret), 'JWT secret is at least 32 characters');
      add('token_secret', 'fail', strong(c.tokenSecret), 'Session token secret is at least 32 characters');
      add('webhook_secret', 'fail', strong(c.webhook.secret), 'Webhook secret is at least 32 characters');
      add('distinct_secrets', 'fail', new Set([c.jwt.secret, c.tokenSecret, c.webhook.secret]).size === 3, 'The three secrets are different from each other');
      add('https', 'fail', c.requireHttps, 'HTTPS is required (PROCTOR_REQUIRE_HTTPS=1 or NODE_ENV=production)');
      add('public_url_https', 'fail', /^https:\/\//.test(c.publicBaseUrl), 'PROCTOR_PUBLIC_BASE_URL is an https URL');
      add('mfa_roles', 'fail', ['admin', 'supervisor'].every((r) => c.mfaRoles.includes(r)), 'Admin and supervisor roles require MFA');
      add('pia_gate', 'fail', c.requirePia, 'Privacy impact assessment gate is on');
      add('database', 'fail', !!c.databaseUrl, 'A PostgreSQL DATABASE_URL is configured (the embedded database is for tests)');
      add('jobs', 'fail', c.jobs.enabled, 'Background jobs are enabled on exactly one instance');
      add('portal_webhook', 'warn', !!c.webhook.url, 'A portal webhook URL is set so events reach the portal');
      add('jwt_issuer_audience', 'warn', !!(c.jwt.issuer && c.jwt.audience), 'JWT issuer and audience are pinned');
      add('cors', 'warn', c.corsOrigins.length > 0 && !c.corsOrigins.includes('*'), 'CORS origins are listed explicitly');
      let writable = false; try { fs.mkdirSync(c.evidenceDir, { recursive: true }); fs.accessSync(c.evidenceDir, fs.constants.W_OK); writable = true; } catch { /* reported below */ }
      add('evidence_dir', 'fail', writable, 'Evidence directory is writable');
      const mig = await ctx.svc.postgresStatus.status();
      add('migrations', 'fail', mig.upToDate, `All migrations applied${mig.pending.length ? ' (pending: ' + mig.pending.join(', ') + ')' : ''}`);
      const h = await ctx.svc.health.selfCheck();
      add('self_check', 'fail', h.status !== 'down', `Self-check status: ${h.status}`);
      add('audit_chain', 'fail', (await ctx.svc.auditLog.verify()).ok, 'Audit log hash chain verifies');
      const pia = (await ctx.db.query("SELECT id FROM privacy_impact_assessments WHERE status='approved' AND review_due_at > $1", [ctx.nowIso()])).rows.length;
      add('approved_pia', 'warn', pia > 0, 'At least one current approved privacy impact assessment exists');
      add('known_gaps', 'warn', false, 'Review LIMITATIONS.md: media gateway, client, and detectors are not part of this system');
      const failing = checks.filter((x) => !x.ok && x.level === 'fail');
      return { ready: failing.length === 0, failing: failing.map((x) => x.id), warnings: checks.filter((x) => !x.ok && x.level === 'warn').map((x) => x.id), checks };
    },
  }),
);
