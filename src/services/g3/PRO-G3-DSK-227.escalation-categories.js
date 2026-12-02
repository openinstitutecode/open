import { defineService } from '../../kernel/define.js';
import { need, rows, insert, nowIso, oneOfList, text, oneScoped } from './_g3.js';

export const CATEGORIES = [
  {
    code: 'suspected_assistance',
    label: 'I think the candidate may be getting help',
    to: 'exam_officer',
    hint: 'Describe what you saw. Do not say what you think it means.',
  },
  {
    code: 'identity_doubt',
    label: 'I doubt this is the registered candidate',
    to: 'exam_officer',
    hint: 'Say what differs from the photo or the earlier check.',
  },
  {
    code: 'technical_stuck',
    label: 'A technical problem I cannot fix',
    to: 'supervisor',
    hint: 'Say what you tried.',
  },
  {
    code: 'welfare',
    label: 'The candidate seems unwell or distressed',
    to: 'supervisor',
    hint: 'Say what you observed and what the candidate said.',
  },
  {
    code: 'arrangement_query',
    label: 'A question about an arrangement',
    to: 'supervisor',
    hint: 'Say what the candidate needs and what the record shows.',
  },
  {
    code: 'room_or_equipment',
    label: 'The room or equipment is not acceptable',
    to: 'supervisor',
    hint: 'Say what is wrong and what you asked them to change.',
  },
  {
    code: 'other',
    label: 'Something else',
    to: 'supervisor',
    hint: 'Say why a person with more authority is needed.',
  },
];

export default defineService(
  {
    code: 'PRO-G3-DSK-227',
    key: 'g3DskEscalationCategories',
    name: 'Escalate with a Category',
    status: 'ui_untested',
    limitations:
      'The category decides who is asked first. It is a routing label, never a finding. Raising goes through the ordinary escalation service.',
  },
  (ctx) => ({
    categories: () => CATEGORIES,

    async raise(p, sessionId, { category, reason, severity = 'normal' } = {}) {
      await oneScoped(ctx, p, sessionId);
      const code = oneOfList(
        category,
        CATEGORIES.map((c) => c.code),
        'category',
      );
      const cat = CATEGORIES.find((c) => c.code === code);
      const why = text(reason, 'reason', { min: 15, max: 500 });
      const made = await ctx.svc.b8InvEscalation.raise(p, sessionId, {
        toRole: cat.to,
        reason: `[${cat.label}] ${why}`,
        severity,
      });
      if (!made.duplicate)
        await insert(ctx, 'g3_escalation_meta', {
          escalation_id: made.id,
          category: code,
          at: nowIso(ctx),
        });
      return { ...made, category: code, routedTo: cat.to };
    },

    /** Open escalations with their category, for the inbox. */
    async categoryOf(p, ids) {
      need(ctx, p, 'live.board.view');
      if (!ids?.length) return {};
      const list = await rows(
        ctx,
        `SELECT * FROM g3_escalation_meta WHERE escalation_id IN (${ids.map((_, i) => `$${i + 1}`).join(',')})`,
        ids,
      );
      return Object.fromEntries(list.map((r) => [r.escalation_id, r.category]));
    },
  }),
);
