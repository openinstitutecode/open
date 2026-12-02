import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-017', key: 'b8AdmIncidentGov', name: "Incident Governance Settings", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** The rules that govern cases as they are configured now, with a plain statement of what each one protects and what is missing. Values come from configuration; changing them is a deployment decision, recorded here only as findings. */
    settings(p) {
      need(ctx, p, 'incident.govern', 'admin.console'); const b = ctx.config.b5 || {}; const rule = (key, value, protects, recommend) => ({ key, value: !!value, protects, gap: value === recommend ? null : `Recommended: ${recommend ? 'on' : 'off'}` });
      const rules = [rule('requireCoi', b.requireCoi, 'Every decision maker has declared whether they have a conflict of interest', true), rule('requireClosureChecklist', b.requireClosureChecklist, 'A case cannot close with mandatory review steps undone', true)];
      return { rules, gaps: rules.filter((r) => r.gap).map((r) => ({ key: r.key, advice: r.gap })), sla: { reviewDays: 5, appealReviewDays: 10, findingWithinDays: 14, explanationWindowHoursDefault: 72 }, note: 'Change these in the service configuration and redeploy; the change is then visible here.' };
    },
    async effectiveness(p) { need(ctx, p, 'incident.govern'); const closed = await count(ctx, "SELECT COUNT(*) AS n FROM proctoring_incidents WHERE institution_id=$1 AND status='closed'", [p.inst]); const withCoi = await count(ctx, "SELECT COUNT(DISTINCT i.id) AS n FROM proctoring_incidents i JOIN b5_coi_declarations c ON c.incident_id=i.id WHERE i.institution_id=$1 AND i.status='closed'", [p.inst]); const withSign = await count(ctx, "SELECT COUNT(DISTINCT i.id) AS n FROM proctoring_incidents i JOIN b8_fairness_signoffs f ON f.incident_id=i.id WHERE i.institution_id=$1 AND i.status='closed'", [p.inst]); return { closedCases: closed, withConflictDeclaration: withCoi, withFairnessSignoff: withSign, coiCoveragePct: pct(withCoi, closed), signoffCoveragePct: pct(withSign, closed) }; },
  }),
);
