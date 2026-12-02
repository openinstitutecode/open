import { defineService } from '../../kernel/define.js';
import { need, incidentFor } from './_g3.js';

export const OPTIONS = {
  substantiated: {
    label: 'Concern substantiated',
    means:
      'The record, taken together, supports the concern. The candidate has had a fair chance to respond.',
    needs: [
      'Linked, sealed evidence',
      'The explanation window has closed or the candidate has answered',
      'Reasons of at least 30 characters',
      'You did not open the case and have no conflict',
    ],
    consequence:
      'The case moves on for a decision about consequences. The candidate is told the finding and can appeal.',
    notFor:
      'Do not use this when the only support is an automated indicator, or when the case is technical.',
  },
  unsubstantiated: {
    label: 'Concern not substantiated',
    means: 'The record does not support the concern, or the explanation answers it.',
    needs: ['Reasons of at least 30 characters', 'You did not open the case and have no conflict'],
    consequence: 'The concern is closed against the candidate. Nothing is recorded as misconduct.',
    notFor: 'Do not use it just because evidence is thin. Use "inconclusive" when you cannot tell.',
  },
  inconclusive: {
    label: 'Inconclusive',
    means: 'There is not enough to say either way.',
    needs: ['Reasons of at least 30 characters', 'You did not open the case and have no conflict'],
    consequence: 'No misconduct is recorded. The case closes and the reasons stay on file.',
    notFor: 'Do not use it to avoid deciding when the record is clear.',
  },
  technically_invalid: {
    label: 'Technical problem, attempt invalid',
    means: 'A technical failure, not the candidate, made the attempt unreliable.',
    needs: ['Reasons of at least 30 characters', 'You did not open the case and have no conflict'],
    consequence:
      'The attempt can be offered again under the usual process. No misconduct is recorded.',
    notFor: 'Do not use it for a conduct concern that happens to have a technical side.',
  },
};

export default defineService(
  {
    code: 'PRO-G3-DSK-261',
    key: 'g3SupFindingOptions',
    name: 'Finding Options with Explanations',
    status: 'ui_untested',
    limitations:
      'The meaning and consequence text is written here as a guide and is not a policy document. For each option it also reports whether the finding could be recorded right now.',
  },
  (ctx) => ({
    async options(p, incidentId) {
      need(ctx, p, 'finding.record', 'incident.review', 'live.board.view');
      let inc = null;
      if (incidentId) inc = await incidentFor(ctx, p, incidentId);
      const items = [];
      for (const [value, o] of Object.entries(OPTIONS)) {
        let ready = null;
        let blockers = [];
        if (inc) {
          const c = await ctx.svc.b8InvFinding.check(p, incidentId, value);
          ready = c.ok;
          blockers = c.problems.filter((x) => !x.soft).map((x) => x.detail);
        }
        items.push({ value, ...o, canRecordNow: ready, blockers });
      }
      return {
        incidentId: incidentId || null,
        caseNo: inc?.case_no || null,
        classification: inc?.classification || null,
        items,
      };
    },
  }),
);
