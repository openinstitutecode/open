import { defineService } from '../../kernel/define.js';

const LABEL = { received: 'received', upheld: 'upheld (the original decision was changed)', dismissed: 'dismissed (the original decision stands)', referred_back: 'referred back for a new review' };

export default defineService(
  { code: 'PRO-B6-NOT-014', key: 'b6AppealNotices', name: 'Appeal Status Notices', status: 'built' },
  (ctx) => ({
    /** Tells the candidate where the appeal stands. The message names the status only: no findings, scores or reviewer identities. */
    async notify(incidentId, status) {
      const label = LABEL[status]; if (!label) return { sent: false, reason: 'status_not_notified' };
      const inc = (await ctx.db.query('SELECT i.case_no, s.student_ref FROM proctoring_incidents i JOIN proctoring_sessions s ON s.id=i.session_id WHERE i.id=$1', [incidentId])).rows[0]; if (!inc) return { sent: false, reason: 'no_incident' };
      await ctx.svc.b5NotifTemplates.ensureDefaults();
      const r = await ctx.svc.b5NotifOutbox.enqueue({ templateCode: 'appeal_status_update', recipientKind: 'candidate', recipientRef: inc.student_ref, scope: `appeal:${incidentId}:${status}`, vars: { reference: inc.case_no, status: label } }); return { sent: !r.duplicate, notificationId: r.id };
    },
  }),
);
