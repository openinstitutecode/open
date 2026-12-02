import { defineService } from '../../kernel/define.js';
import {
  need,
  rows,
  one,
  insert,
  nowIso,
  text,
  oneOfList,
  notFound,
  audit,
  ms,
  minutesOf,
} from './_g3.js';

export const OUTCOMES = [
  { code: 'resolved_on_desk', label: 'Resolved at the desk', needsNote: false },
  { code: 'advice_given', label: 'Advice given to the invigilator', needsNote: false },
  { code: 'referred_officer', label: 'Passed to the exam officer', needsNote: true },
  { code: 'referred_support', label: 'Passed to technical support', needsNote: true },
  { code: 'incident_opened', label: 'An incident was opened', needsNote: true },
  { code: 'no_action', label: 'Looked at, no action needed', needsNote: true },
  { code: 'candidate_gone', label: 'The candidate had left or finished', needsNote: false },
];

export default defineService(
  {
    code: 'PRO-G3-DSK-254',
    key: 'g3SupEscalationOutcomes',
    name: 'Escalation Resolve with Outcome Codes',
    status: 'ui_untested',
    limitations:
      'The outcome code is stored beside the ordinary resolution so escalations can be counted by how they ended. It is a label, not a judgement of the candidate.',
  },
  (ctx) => ({
    outcomes: () => OUTCOMES,

    async resolve(p, escalationId, { outcomeCode, note } = {}) {
      const code = oneOfList(
        outcomeCode,
        OUTCOMES.map((o) => o.code),
        'outcomeCode',
      );
      const o = OUTCOMES.find((x) => x.code === code);
      const body = text(note, 'note', {
        required: o.needsNote,
        min: o.needsNote ? 10 : 1,
        max: 500,
      });
      const e = await one(ctx, 'SELECT id FROM b8_escalations WHERE id=$1', [escalationId]);
      if (!e) throw notFound('No such escalation');
      const resolution =
        `${o.label}${body ? `: ${body}` : '. Closed with no further note.'}`.padEnd(10, '.');
      const out = await ctx.svc.b8InvEscalation.resolve(p, escalationId, resolution);
      await insert(ctx, 'g3_escalation_outcomes', {
        escalation_id: escalationId,
        outcome_code: code,
        note: body || '',
        actor: p.userRef,
        at: nowIso(ctx),
      });
      await audit(ctx, p, 'desk.escalation_outcome', 'escalation', escalationId, { outcome: code });
      return { ...out, outcome: code };
    },

    /** How escalations ended in the last week, and how long they took. */
    async summary(p) {
      need(ctx, p, 'oversight.view', 'incident.manage');
      const since = new Date(ctx.clock.now() - 7 * 86400000).toISOString();
      const list = await rows(
        ctx,
        `SELECT o.outcome_code, e.created_at, o.at FROM g3_escalation_outcomes o JOIN b8_escalations e ON e.id=o.escalation_id
         JOIN proctoring_sessions s ON s.id=e.session_id WHERE s.institution_id=$1 AND o.at>=$2`,
        [p.inst, since],
      );
      return {
        total: list.length,
        byOutcome: OUTCOMES.map((o) => {
          const mine = list.filter((r) => r.outcome_code === o.code);
          const mins = mine
            .map((r) => minutesOf(ms(r.at) - ms(r.created_at)))
            .sort((a, b) => a - b);
          return {
            code: o.code,
            label: o.label,
            count: mine.length,
            medianMinutes: mins.length ? mins[Math.floor(mins.length / 2)] : null,
          };
        }),
      };
    },
  }),
);
