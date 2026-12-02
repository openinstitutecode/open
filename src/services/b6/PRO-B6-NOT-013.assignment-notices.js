import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B6-NOT-013', key: 'b6AssignmentNotices', name: 'Invigilator Assignment Notices', status: 'built' },
  (ctx) => ({
    /** One message per invigilator and exam per five-minute window (a bulk assignment is one notice with a count, not fifty). Contains no candidate details. */
    async notify({ invigilator, examId, sessionId, previous }, { windowMs = 300000 } = {}) {
      if (!invigilator || invigilator === 'system') return { sent: false };
      const bucket = Math.floor(ctx.clock.now() / windowMs); const count = Number((await ctx.db.query('SELECT COUNT(*) AS n FROM invigilator_assignments WHERE invigilator=$1 AND exam_id=$2 AND ended_at IS NULL AND assigned_at >= $3', [invigilator, examId, iso(bucket * windowMs)])).rows[0].n);
      const by = (await ctx.db.query('SELECT assigned_by FROM invigilator_assignments WHERE session_id=$1 AND ended_at IS NULL', [sessionId])).rows[0]?.assigned_by || 'an administrator';
      await ctx.svc.b5NotifTemplates.ensureDefaults();
      const r = await ctx.svc.b5NotifOutbox.enqueue({ templateCode: 'invigilator_assigned', recipientKind: 'staff', recipientRef: invigilator, scope: `${examId}:${bucket}`, vars: { examId, count, assignedBy: by } });
      if (previous && previous !== invigilator) await ctx.svc.opsAlerts?.raise('assignment_changed', sessionId, { from: previous, to: invigilator }).catch(() => {}); return { sent: !r.duplicate, notificationId: r.id, windowCount: count };
    },
  }),
);
