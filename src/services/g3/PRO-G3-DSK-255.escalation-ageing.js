import { defineService } from '../../kernel/define.js';
import { need, rows, ms, minutesOf } from './_g3.js';

const BUCKETS = [
  { key: 'under_15', label: 'Under 15 min', from: 0, to: 15 },
  { key: 'm15_30', label: '15 to 30 min', from: 15, to: 30 },
  { key: 'm30_60', label: '30 to 60 min', from: 30, to: 60 },
  { key: 'over_60', label: 'Over an hour', from: 60, to: Infinity },
];
export const SLA_MINUTES = { urgent: 15, normal: 30 };

export default defineService(
  {
    code: 'PRO-G3-DSK-255',
    key: 'g3SupEscalationAgeing',
    name: 'Escalation Ageing Chart',
    status: 'ui_untested',
    limitations:
      'The waiting-time targets (15 minutes urgent, 30 normal) are defaults set here, not a College policy. Change them in this file or ask the administrator to set policy before relying on the breach counts.',
  },
  (ctx) => ({
    async chart(p) {
      need(ctx, p, 'oversight.view', 'incident.manage');
      const now = ctx.clock.now();
      const open = await rows(
        ctx,
        `SELECT e.id, e.to_role, e.severity, e.status, e.created_at, s.student_ref FROM b8_escalations e JOIN proctoring_sessions s ON s.id=e.session_id
         WHERE e.status<>'resolved' AND s.institution_id=$1`,
        [p.inst],
      );
      const aged = open.map((e) => ({ ...e, minutes: minutesOf(now - ms(e.created_at)) }));
      const buckets = BUCKETS.map((b) => {
        const mine = aged.filter((e) => e.minutes >= b.from && e.minutes < b.to);
        return {
          key: b.key,
          label: b.label,
          count: mine.length,
          urgent: mine.filter((e) => e.severity === 'urgent').length,
          untaken: mine.filter((e) => e.status === 'open').length,
        };
      });
      const breaches = aged.filter((e) => e.minutes > (SLA_MINUTES[e.severity] ?? 30));
      const byRole = {};
      for (const e of aged) byRole[e.to_role] = (byRole[e.to_role] || 0) + 1;
      return {
        total: open.length,
        buckets,
        breaches: breaches.length,
        oldestMinutes: aged.reduce((m, e) => Math.max(m, e.minutes), 0),
        byRole,
        targets: SLA_MINUTES,
        worst: breaches
          .sort((a, b) => b.minutes - a.minutes)
          .slice(0, 5)
          .map((e) => ({
            id: e.id,
            studentRef: e.student_ref,
            minutes: e.minutes,
            severity: e.severity,
            toRole: e.to_role,
            taken: e.status === 'taken',
          })),
      };
    },
  }),
);
