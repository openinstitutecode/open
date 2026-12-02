import { defineService } from '../../kernel/define.js';
import { need, one, rows, incidentFor, asJson, ms, minutesOf } from './_g3.js';

export const ROUTES = {
  support: {
    label: 'Technical support',
    why: 'It looks like a technical problem. Support can help the candidate and, if needed, note the cause.',
  },
  reviewer_pool: {
    label: 'A reviewer',
    why: 'There is enough material for a reviewer to look at. A reviewer decides; this is not a finding.',
  },
  exam_officer: {
    label: 'The exam officer',
    why: 'It is serious or has several kinds of material. The exam officer should assign it.',
  },
  hold_and_watch: {
    label: 'Keep watching',
    why: 'There is not enough yet. Keep the session in view and add to the incident if more happens.',
  },
};

export default defineService(
  {
    code: 'PRO-G3-DSK-229',
    key: 'g3DskTriageRoute',
    name: 'Incident Triage with Suggested Route',
    status: 'ui_untested',
    limitations:
      'The route is advice from priority, classification and how much material is linked. Staff may route differently. It does not assign anyone.',
  },
  (ctx) => ({
    async view(p, incidentId) {
      need(ctx, p, 'incident.open', 'incident.manage', 'review.workspace', 'live.board.view');
      const inc = await incidentFor(ctx, p, incidentId);
      const tri = await one(ctx, 'SELECT * FROM b8_triage WHERE incident_id=$1', [incidentId]);
      const links = await rows(
        ctx,
        'SELECT ref_type, COUNT(*) AS n FROM incident_links WHERE incident_id=$1 GROUP BY ref_type',
        [incidentId],
      );
      const count = Object.fromEntries(links.map((l) => [l.ref_type, Number(l.n)]));
      const material = Object.values(count).reduce((a, b) => a + b, 0);
      const kinds = Object.keys(count).length;
      const priority = tri ? Number(tri.priority) : 0;
      let route = 'hold_and_watch';
      const because = [];
      if (inc.classification === 'technical') {
        route = 'support';
        because.push('It was opened as a technical case.');
      } else if (priority >= 60 || kinds >= 3) {
        route = 'exam_officer';
        because.push(
          priority >= 60 ? 'The triage priority is high.' : 'Three kinds of material are linked.',
        );
      } else if (material >= 2 || priority >= 25) {
        route = 'reviewer_pool';
        because.push(`${material} item${material === 1 ? ' is' : 's are'} linked.`);
      } else because.push('Only one item is linked and the priority is low.');
      const sealed =
        (tri && asJson(tri.factors, []).find((f) => f.factor === 'sealed_evidence')?.value) || 0;
      if (sealed)
        because.push(`${sealed} sealed evidence item${sealed === 1 ? '' : 's'} support it.`);
      return {
        incidentId,
        caseNo: inc.case_no,
        studentRef: inc.student_ref,
        classification: inc.classification,
        status: inc.status,
        ageMinutes: minutesOf(ctx.clock.now() - ms(inc.created_at)),
        triage: tri && { band: tri.band, priority, factors: asJson(tri.factors, []) },
        linked: count,
        suggestedRoute: { code: route, ...ROUTES[route] },
        because,
        allRoutes: Object.entries(ROUTES).map(([code, r]) => ({ code, ...r })),
        note: 'The route is a suggestion. The case is not assigned by looking at this page.',
      };
    },
  }),
);
