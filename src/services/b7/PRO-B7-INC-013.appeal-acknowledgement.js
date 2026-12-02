import { defineService } from '../../kernel/define.js';
import { conflict, notFound } from '../../kernel/errors.js';
import { need, one, rows, nowIso } from './_util.js';
import { iso, ms } from '../../kernel/util.js';

export const ACK_WITHIN_MS = 48 * 3600000;

export default defineService(
  { code: 'PRO-B7-INC-013', key: 'b7AppealAck', name: 'Appeal Acknowledgement', status: 'built' },
  (ctx) => ({
    /** Registers every appeal that has no acknowledgement record yet, with a 48-hour acknowledgement deadline counted from the appeal. */
    async sync() { const r = await rows(ctx, "SELECT v.id,v.incident_id,v.created_at FROM proctoring_incident_reviews v LEFT JOIN b7_appeal_acks a ON a.review_id=v.id WHERE v.kind='appeal' AND a.id IS NULL"); for (const x of r) await ctx.db.query('INSERT INTO b7_appeal_acks (id,incident_id,review_id,due_at) VALUES ($1,$2,$3,$4) ON CONFLICT (review_id) DO NOTHING', [`aa:${x.id}`, x.incident_id, x.id, iso(ms(x.created_at) + ACK_WITHIN_MS)]); return { registered: r.length }; },
    /** Sends the candidate a plain acknowledgement (appeal received, what happens next, the decision timeline) and records who sent it and when. The message carries no case detail beyond the case number. */
    async acknowledge(principal, incidentId, { message = null } = {}) {
      need(ctx, principal, 'appeal.manage'); await this.sync(); const a = await one(ctx, 'SELECT a.* FROM b7_appeal_acks a WHERE a.incident_id=$1 AND a.acked_at IS NULL ORDER BY a.due_at LIMIT 1', [incidentId]); if (!a) throw conflict('no unacknowledged appeal on this case', 'nothing_to_acknowledge'); const inc = await one(ctx, 'SELECT i.case_no, i.institution_id, s.student_ref FROM proctoring_incidents i JOIN proctoring_sessions s ON s.id=i.session_id WHERE i.id=$1', [incidentId]); if (!inc || inc.institution_id !== principal.inst) throw notFound('No such incident');
      const text = message || `We have received your appeal for case ${inc.case_no}. It will be reviewed by someone who was not involved in the original decision. You will be told the outcome and the reasons in writing.`; await ctx.svc.webhooks.enqueue({ kind: 'notification', target: 'channel:email', payload: { type: 'appeal_ack', studentRef: inc.student_ref, subject: `Appeal received: case ${inc.case_no}`, text }, idempotencyKey: `appeal.ack:${a.review_id}` });
      await ctx.db.query('UPDATE b7_appeal_acks SET acked_by=$1, acked_at=$2 WHERE id=$3', [principal.userRef, nowIso(ctx), a.id]); return { acknowledged: true, withinDeadline: ctx.clock.now() <= ms(a.due_at) };
    },
    async overdue(principal) { need(ctx, principal, 'appeal.manage'); await this.sync(); return rows(ctx, 'SELECT incident_id,review_id,due_at FROM b7_appeal_acks WHERE acked_at IS NULL AND due_at < $1 ORDER BY due_at', [nowIso(ctx)]); },
  }),
);
