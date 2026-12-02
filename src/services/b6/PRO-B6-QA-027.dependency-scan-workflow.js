import { defineService } from '../../kernel/define.js';
import { badRequest, notFound } from '../../kernel/errors.js';
import { iso, ms } from '../../kernel/util.js';
import { auditAs, clean, need } from './_util.js';

/** Days allowed from first sighting to resolution, by advisory severity. */
export const SLA_DAYS = { critical: 7, high: 14, moderate: 45, low: 90 };

export default defineService(
  { code: 'PRO-B6-QA-027', key: 'b6QaDependencyWorkflow', name: 'Dependency Scanning Workflow', status: 'built' },
  (ctx) => ({
    /** Decides what happens to a finding. "accepted" and "false_positive" need a written reason and are visible in the report; "fixed" is set by the scanner when the vulnerable version is gone. */
    async triage(principal, findingId, { status, remediation, owner }) {
      need(ctx, principal, 'security.manage'); if (!['open', 'accepted', 'false_positive'].includes(status)) throw badRequest('status must be open, accepted or false_positive'); if (status !== 'open' && (!remediation || String(remediation).trim().length < 15)) throw badRequest('explain the decision (at least 15 characters)');
      const r = await ctx.db.query('UPDATE b6_dep_findings SET status=$1, remediation=$2, owner=COALESCE($3,owner), updated_at=$4 WHERE id=$5', [status, remediation ? clean(remediation, 400) : null, owner || null, iso(ctx.clock.now()), findingId]); if (!r.rowCount) throw notFound('finding not found'); await auditAs(ctx, principal, 'dependency.triage', 'finding', findingId, { status }); return { findingId, status };
    },
    async report() {
      const now = ctx.clock.now(); const rows = (await ctx.db.query('SELECT f.*, a.severity, a.summary, a.fixed_in FROM b6_dep_findings f JOIN b6_advisories a ON a.id=f.advisory_id ORDER BY f.first_seen_at')).rows; const open = rows.filter((r) => r.status === 'open').map((r) => { const age = Math.floor((now - ms(r.first_seen_at)) / 86400000); return { id: r.id, package: r.package, version: r.version, severity: r.severity, advisory: r.advisory_id, fixedIn: r.fixed_in, ageDays: age, slaDays: SLA_DAYS[r.severity], overSla: age > SLA_DAYS[r.severity], owner: r.owner }; });
      return { open: open.length, overSla: open.filter((o) => o.overSla).length, unowned: open.filter((o) => !o.owner).length, accepted: rows.filter((r) => r.status === 'accepted').length, fixed: rows.filter((r) => r.status === 'fixed').length, findings: open.sort((a, b) => Number(b.overSla) - Number(a.overSla) || b.ageDays - a.ageDays) };
    },
    /** A release gate: fails while any high or critical finding is open past its deadline. */
    async gate() { const r = await this.report(); const blocking = r.findings.filter((f) => f.overSla && ['high', 'critical'].includes(f.severity)); return { ok: blocking.length === 0, blocking }; },
  }),
);
