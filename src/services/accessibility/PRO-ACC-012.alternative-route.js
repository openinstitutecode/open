import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { attest, latest } from '../../kernel/attest.js';

export default defineService(
  { code: 'PRO-ACC-012', key: 'alternativeRoute', name: 'Alternative Examination Route', status: 'built' },
  (ctx) => ({
    /**
     * An approved alternative_route accommodation moves the candidate to a physically supervised sitting: remote camera, microphone,
     * screen and live-view collection are switched off in their frozen policy (PRO-CORE-005) and the session is admitted only after staff
     * confirm the candidate's attendance at a named venue.
     */
    applies(session) { return !!pj(session.policy_snapshot).session.alternativeRoute; },
    async confirmAttendance(principal, sessionId, { venue, note = '' }) {
      await ctx.svc.rbac.authorize(principal, 'identity.review', { sessionId });
      const s = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      if (!this.applies(s)) throw conflict('This session is not on the alternative route', 'not_alternative_route');
      if (typeof venue !== 'string' || venue.trim().length < 3 || venue.length > 120) throw badRequest('venue (3-120 characters) required');
      await attest(ctx, sessionId, 'venue_attendance', principal.userRef, { venue: venue.trim(), note: String(note).slice(0, 300) });
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'route.attendance', targetType: 'session', targetId: sessionId, details: { venue } });
      const adm = await ctx.svc.waitingRoom.tryAdmit(sessionId);
      return { confirmed: true, admitted: adm.admitted };
    },
    async confirmed(sessionId) { return !!(await latest(ctx, sessionId, 'venue_attendance')); },
  }),
);
