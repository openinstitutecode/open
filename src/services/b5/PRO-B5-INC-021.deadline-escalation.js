import { defineService } from '../../kernel/define.js';
import { iso, ms } from '../../kernel/util.js';
import { auditAs, need } from './_util.js';

export default defineService(
  { code: 'PRO-B5-INC-021', key: 'b5ReviewDeadlines', name: 'Review Deadline Escalation', status: 'built' },
  (ctx) => ({
    /** An open case is due `slaDays` after it was opened. Each case is escalated once when the deadline is near and once when missed (primary key), through the operator alert channel. */
    async scan(principal = null, { slaDays = ctx.config.b5.reviewSlaDays ?? 5, approachingHours = 24 } = {}) {
      if (principal) need(ctx, principal, 'incident.govern'); const now = ctx.clock.now(); const out = [];
      for (const i of (await ctx.db.query("SELECT id, case_no, status, created_at FROM proctoring_incidents WHERE status NOT IN ('closed','appealed')")).rows) {
        const due = ms(i.created_at) + slaDays * 86400000; const stage = now > due ? 'missed' : due - now <= approachingHours * 3600000 ? 'approaching' : null; if (!stage) continue;
        const dueIso = iso(due); const ins = await ctx.db.query('INSERT INTO b5_review_escalations (incident_id,stage,due_at,escalated_at) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [i.id, stage, dueIso, iso(now)]);
        if (ins.rowCount) { await ctx.svc.opsAlerts.raise(`review_deadline_${stage}`, i.id, { caseNo: i.case_no, status: i.status, dueAt: dueIso }).catch(() => {}); out.push({ incidentId: i.id, caseNo: i.case_no, stage, dueAt: dueIso }); }
      }
      if (principal && out.length) await auditAs(ctx, principal, 'incident.deadline.scan', 'incidents', 'bulk', { escalated: out.length });
      return { escalated: out };
    },
  }),
);
