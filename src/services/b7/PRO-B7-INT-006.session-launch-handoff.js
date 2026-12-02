import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden, unauthorized, notFound } from '../../kernel/errors.js';
import { randomToken, sha256, iso, ms } from '../../kernel/util.js';
import { need, put, one, nowIso } from './_util.js';

export const TTL_MS = 120000;

export default defineService(
  { code: 'PRO-B7-INT-006', key: 'b7LaunchHandoff', name: 'Session Launch Handoff', status: 'built' },
  (ctx) => ({
    /** The portal asks for a one-time launch ticket for a specific candidate and exam; only its hash is stored. The return URL must be on an allowed origin. */
    async issue(principal, { examId, studentRef, returnUrl = null }) {
      need(ctx, principal, 'portal.sync'); if (!examId || !studentRef) throw badRequest('examId and studentRef required');
      const roster = await one(ctx, 'SELECT enrolment_status FROM portal_roster WHERE exam_id=$1 AND student_ref=$2', [examId, studentRef]); if (!roster) throw notFound('Candidate is not on the roster for this exam', 'not_on_roster'); if (roster.enrolment_status !== 'enrolled') throw forbidden(`Candidate is ${roster.enrolment_status}`, 'not_enrolled');
      let ret = null; if (returnUrl) { const r = ctx.svc.b6SafeRedirect.resolve(returnUrl, null); if (!r.safe) throw badRequest(`returnUrl refused: ${r.reason}`, null, 'bad_return_url'); ret = r.url; }
      const ticket = randomToken(24); await put(ctx, 'b7_launch_tickets', { hash: sha256(ticket), exam_id: examId, student_ref: studentRef, return_url: ret, expires_at: iso(ctx.clock.now() + TTL_MS), created_by: principal.userRef, created_at: nowIso(ctx) });
      return { ticket, expiresInSec: TTL_MS / 1000, launchUrl: `${ctx.config.publicBaseUrl}/app/candidate.html?exam=${encodeURIComponent(examId)}#ticket=${ticket}` };
    },
    /** The candidate's browser exchanges the ticket for a short-lived candidate token. Single use; expired and reused tickets fail the same way an unknown one does. */
    async redeem(ticket) {
      const row = await one(ctx, 'SELECT * FROM b7_launch_tickets WHERE hash=$1', [sha256(String(ticket || ''))]); if (!row || row.redeemed_at || ctx.clock.now() > ms(row.expires_at)) throw unauthorized('Launch ticket invalid or expired', 'bad_launch_ticket');
      const u = await ctx.db.query('UPDATE b7_launch_tickets SET redeemed_at=$1 WHERE id=$2 AND redeemed_at IS NULL', [nowIso(ctx), row.id]); if (!u.rowCount) throw unauthorized('Launch ticket invalid or expired', 'bad_launch_ticket');
      const token = ctx.svc.portalAuth.issue({ sub: row.student_ref, role: 'candidate', student_ref: row.student_ref, inst: ctx.config.institutionId }, 3600); return { token, examId: row.exam_id, returnUrl: row.return_url, expiresInSec: 3600 };
    },
    async purge() { const r = await ctx.db.query('DELETE FROM b7_launch_tickets WHERE expires_at < $1', [iso(ctx.clock.now() - 3600000)]); return { purged: r.rowCount }; },
  }),
);
