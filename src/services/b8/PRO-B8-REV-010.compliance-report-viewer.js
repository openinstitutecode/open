import { defineService } from '../../kernel/define.js';
import { need, rows, one, count, median, percentile, pct, round, DAY } from './_b8.js';
import { badRequest } from '../../kernel/errors.js';
import { ms, iso } from '../../kernel/util.js';

export const CLOSE_SLA_DAYS = 14;
export default defineService(
  { code: 'PRO-B8-REV-010', key: 'b8RevCompliance', name: 'Compliance Report Viewer', status: 'ui_untested', limitations: 'Metrics and their definitions are tested through the API with seeded cases; the report page was NOT opened in a browser. Legal sufficiency for the Kenya Data Protection Act needs counsel.' },
  (ctx) => ({
    /** Case-handling and data-rights metrics for a period. Every metric carries its definition so the number cannot be read as more than it is. */
    async report(p, { from, to } = {}) {
      need(ctx, p, 'review.workspace', 'report.view'); const end = to ? ms(to) : ctx.clock.now(); const start = from ? ms(from) : end - 90 * DAY; if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) throw badRequest('from must be before to');
      const [a, b] = [iso(start), iso(end)]; const inc = await rows(ctx, 'SELECT id,status,classification,created_at,explanation_due_at,appeal_due_at FROM proctoring_incidents WHERE institution_id=$1 AND created_at>=$2 AND created_at<=$3', [p.inst, a, b]);
      const closes = {}; for (const r of await rows(ctx, "SELECT incident_id, MIN(created_at) AS at FROM proctoring_incident_reviews WHERE kind='finding' GROUP BY incident_id")) closes[r.incident_id] = ms(r.at);
      const days = inc.filter((i) => closes[i.id]).map((i) => (closes[i.id] - ms(i.created_at)) / DAY); const within = days.filter((d) => d <= CLOSE_SLA_DAYS).length;
      const withExplOffer = inc.filter((i) => i.classification === 'integrity_concern' && i.explanation_due_at).length; const integrity = inc.filter((i) => i.classification === 'integrity_concern').length;
      const appeals = await count(ctx, "SELECT COUNT(*) AS n FROM proctoring_incident_reviews r JOIN proctoring_incidents i ON i.id=r.incident_id WHERE i.institution_id=$1 AND r.kind='appeal' AND r.created_at>=$2 AND r.created_at<=$3", [p.inst, a, b]);
      const appealOutcomes = await rows(ctx, "SELECT r.outcome FROM proctoring_incident_reviews r JOIN proctoring_incidents i ON i.id=r.incident_id WHERE i.institution_id=$1 AND r.kind='appeal_outcome' AND r.created_at>=$2 AND r.created_at<=$3", [p.inst, a, b]);
      const pr = await rows(ctx, 'SELECT status,due_at,created_at,closed_at FROM privacy_requests WHERE institution_id=$1 AND created_at>=$2 AND created_at<=$3', [p.inst, a, b]); const prClosed = pr.filter((r) => r.closed_at); const prOnTime = prClosed.filter((r) => ms(r.closed_at) <= ms(r.due_at)).length; const prOverdue = pr.filter((r) => !r.closed_at && ms(r.due_at) < end).length;
      const holds = await count(ctx, 'SELECT COUNT(*) AS n FROM legal_holds WHERE institution_id=$1 AND released_at IS NULL', [p.inst]); const security = await count(ctx, 'SELECT COUNT(*) AS n FROM security_incidents WHERE institution_id=$1 AND detected_at>=$2 AND detected_at<=$3', [p.inst, a, b]);
      const m = (key, value, definition) => ({ key, value, definition });
      return { period: { from: a, to: b }, metrics: [m('cases_opened', inc.length, 'Incidents created in the period'), m('cases_with_finding', days.length, 'Of those, cases that have a recorded finding'), m('median_days_to_finding', round(median(days), 1), 'Median days from opening to first finding'), m('p90_days_to_finding', round(percentile(days, 0.9), 1), '90th percentile days from opening to first finding'), m('finding_within_sla_pct', pct(within, days.length), `Share of findings recorded within ${CLOSE_SLA_DAYS} days`), m('explanation_offered_pct', pct(withExplOffer, integrity), 'Integrity concerns where the candidate was offered an explanation window'), m('appeals_lodged', appeals, 'Appeals recorded in the period'), m('appeals_decided', appealOutcomes.length, 'Appeal outcomes recorded in the period'), m('appeal_outcomes', Object.fromEntries([...new Set(appealOutcomes.map((r) => r.outcome))].map((o) => [o, appealOutcomes.filter((r) => r.outcome === o).length])), 'Count by recorded outcome text'), m('privacy_requests', pr.length, 'Data-subject requests received'), m('privacy_closed_on_time_pct', pct(prOnTime, prClosed.length), 'Closed requests answered by their due date'), m('privacy_overdue_now', prOverdue, 'Open requests past their due date at the end of the period'), m('legal_holds_active', holds, 'Holds in force now'), m('security_incidents', security, 'Security incidents detected in the period')], notes: ['Counts are for the institution only.', 'A metric of 0 with nothing to measure is shown as 0, not as "100% compliant".'] };
    },
  }),
);
