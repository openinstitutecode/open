import { defineService } from '../../kernel/define.js';
import { iso, uuid } from '../../kernel/util.js';
import { forbidden } from '../../kernel/errors.js';
import { registerHandler } from './_util.js';

export const RULES = { denials: { windowMs: 600000, min: 5 }, bulk: { windowMs: 3600000, minDistinct: 30 }, exportsAfterDenial: { windowMs: 900000 } };

export default defineService(
  { code: 'PRO-B6-SEC-021', key: 'b6EvidenceAbuse', name: 'Evidence Access Abuse Detection', status: 'built' },
  (ctx) => {
    const detect = async () => {
      const now = ctx.clock.now(); const found = []; const open = async (actor, kind, denied, distinct, windowMs) => {
        const ex = (await ctx.db.query("SELECT id FROM b6_evidence_abuse WHERE actor=$1 AND kind=$2 AND status='open' AND at >= $3", [actor, kind, iso(now - windowMs)])).rows[0]; if (ex) return;
        await ctx.db.query("INSERT INTO b6_evidence_abuse (id,actor,kind,denied,distinct_targets,window_start,status,at) VALUES ($1,$2,$3,$4,$5,$6,'open',$7)", [uuid(), actor, kind, denied, distinct, iso(now - windowMs), iso(now)]); found.push({ actor, kind }); await ctx.svc.opsAlerts?.raise('evidence_access_abuse', actor, { kind, denied, distinct }).catch(() => {});
      };
      for (const r of (await ctx.db.query('SELECT actor, COUNT(*) AS n, COUNT(DISTINCT evidence_id) AS d FROM proctoring_evidence_access_logs WHERE allowed=0 AND at >= $1 GROUP BY actor', [iso(now - RULES.denials.windowMs)])).rows) if (Number(r.n) >= RULES.denials.min) await open(r.actor, 'repeated_denials', Number(r.n), Number(r.d), RULES.denials.windowMs);
      for (const r of (await ctx.db.query('SELECT actor, COUNT(DISTINCT evidence_id) AS d FROM proctoring_evidence_access_logs WHERE allowed=1 AND at >= $1 GROUP BY actor', [iso(now - RULES.bulk.windowMs)])).rows) if (Number(r.d) >= RULES.bulk.minDistinct) await open(r.actor, 'bulk_access', 0, Number(r.d), RULES.bulk.windowMs);
      for (const r of (await ctx.db.query("SELECT a.actor, COUNT(*) AS n FROM proctoring_evidence_access_logs a WHERE a.action='export' AND a.allowed=1 AND a.at >= $1 AND EXISTS (SELECT 1 FROM proctoring_evidence_access_logs d WHERE d.actor=a.actor AND d.allowed=0 AND d.at >= $1) GROUP BY a.actor", [iso(now - RULES.exportsAfterDenial.windowMs)])).rows) await open(r.actor, 'export_after_denial', 0, Number(r.n), RULES.exportsAfterDenial.windowMs);
      return { flagged: found };
    };
    registerHandler(ctx, { type: 'evidence.abuse_scan', priority: 3, timeoutMs: 30000, expectedMs: 5000, maxAttempts: 2, concurrency: 1, fn: async () => detect() });
    return {
      detect,
      async list(status = 'open') { return (await ctx.db.query('SELECT id, actor, kind, denied, distinct_targets, at, status FROM b6_evidence_abuse WHERE status=$1 ORDER BY at DESC LIMIT 200', [status])).rows; },
      async review(principal, id, dismiss) { if (!ctx.svc.rbac.hasPermission(principal, 'security.manage')) throw forbidden('security.manage required'); const r = await ctx.db.query("UPDATE b6_evidence_abuse SET status=$1 WHERE id=$2 AND status='open'", [dismiss ? 'dismissed' : 'reviewed', id]); await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'evidence_abuse.review', targetType: 'signal', targetId: id, details: { dismiss: !!dismiss } }); return { updated: !!r.rowCount }; },
    };
  },
);
