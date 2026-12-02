import { defineService } from '../../kernel/define.js';
import { iso, sha256, uuid } from '../../kernel/util.js';
import { AppError } from '../../kernel/errors.js';
import { auditAs, need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-OBS-022', key: 'b6DiagnosticExport', name: 'Safe Diagnostic Export', status: 'built' },
  (ctx) => ({
    /** Support bundle for a vendor or colleague: configuration reduced to what is set (never the values), service and job state, recent errors, latency, check results. Identifiers are hashed; free text is scrubbed. */
    async build(principal) {
      need(ctx, principal, 'diag.export'); let redactions = 0; const scrub = (s) => { const o = String(s); const r = ctx.svc.b6SecretScan.redactLine(ctx.svc.b5NotifRedaction.redact(o)); if (r !== o) redactions++; return r; };
      const h = (v) => (v ? sha256(String(v)).slice(0, 10) : null); const c = ctx.config;
      const config = { institution: h(c.institutionId), db: ctx.db.kind, jwt: { hs256: !!c.jwt.allowHs256, issuerSet: !!c.jwt.issuer, audienceSet: !!c.jwt.audience, oidc: !!(c.oidc.issuer || c.oidc.jwksUrl) }, channels: Object.fromEntries(Object.entries(c.channels || {}).map(([k, v]) => [k, !!v])), media: { provider: c.media.provider }, sharedRateLimits: !!c.sharedRateLimits, activeKeyId: h(c.activeKey), evidenceDirSet: !!c.evidenceDir };
      const q = async (sql, p = []) => (await ctx.db.query(sql, p)).rows; const since = iso(ctx.clock.now() - 86400000);
      const jobs = await q('SELECT status, COUNT(*) AS n FROM b5_jobs GROUP BY status'); const alerts = await q('SELECT kind, COUNT(*) AS n FROM ops_alerts WHERE created_at >= $1 GROUP BY kind', [since]).catch(() => []); const checks = await q('SELECT kind, ok, at FROM b5_check_runs ORDER BY at DESC LIMIT 20');
      const bundle = { generatedAt: iso(ctx.clock.now()), release: ctx.svc.b5Inventory?.releaseVersion?.() || null, node: process.version, config, jobs, alerts24h: alerts, latency: ctx.svc.b6ApiLatency.snapshot({ minCount: 5 }).slice(0, 15), recentLogs: ctx.svc.b6Logs.recent({ level: 'error', limit: 50 }).map((l) => ({ ...l, msg: scrub(l.msg) })), checks, migrations: (await q('SELECT name FROM schema_migrations ORDER BY name')).map((m) => m.name), resources: await ctx.svc.b6ResourceMonitor.history(5) };
      const text = JSON.stringify(bundle); const id = uuid(); await ctx.db.query('INSERT INTO b6_diag_exports (id,actor,redactions,bytes,at) VALUES ($1,$2,$3,$4,$5)', [id, principal.userRef, redactions, Buffer.byteLength(text), iso(ctx.clock.now())]); await auditAs(ctx, principal, 'diagnostics.export', 'bundle', id, { bytes: Buffer.byteLength(text), redactions });
      const leaked = ctx.svc.b6SecretScan.scanText(text).length + (ctx.svc.b6ClientSecrets.secretValues().some((s) => text.includes(s)) ? 1 : 0); if (leaked) throw new AppError(500, 'diagnostic_leak', 'diagnostic bundle failed its own leak check and was withheld'); return { id, bundle };
    },
  }),
);
