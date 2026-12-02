import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';
import { attest, latest } from '../../kernel/attest.js';

export default defineService(
  { code: 'PRO-2CAM-009', key: 'placementPreview', name: 'Placement Preview', status: 'built' },
  (ctx) => ({
    async activeDevice(sessionId) { return (await ctx.db.query("SELECT id, label FROM proctoring_devices WHERE session_id=$1 AND role='secondary_camera' AND status='active' ORDER BY bound_at DESC LIMIT 1", [sessionId])).rows[0] || null; },
    /** Candidate: "the approved area is visible in the preview". Tied to the CURRENT device, so replacing the camera voids earlier confirmations. */
    async candidateConfirm(session, { areaVisible, framesShown }) {
      const d = await this.activeDevice(session.id);
      if (!d) throw conflict('No secondary camera is paired', 'no_secondary_device');
      if (areaVisible !== true) throw badRequest('areaVisible must be true; move the camera until the approved area is in view');
      if (!Number.isFinite(framesShown) || framesShown < 5) throw badRequest('The preview must have rendered at least 5 frames');
      await attest(ctx, session.id, 'placement_candidate', session.student_ref, { framesShown }, d.id);
      await ctx.svc.waitingRoom.tryAdmit(session.id);
      return { confirmed: true, deviceId: d.id };
    },
    /** Invigilator: looked at the same preview and agrees the area is covered (and nothing outside the approved area is). */
    async invigilatorConfirm(principal, sessionId, { note = null, outsideAreaVisible = false } = {}) {
      await ctx.svc.rbac.authorize(principal, 'camera.confirm', { sessionId });
      const d = await this.activeDevice(sessionId);
      if (!d) throw conflict('No secondary camera is paired', 'no_secondary_device');
      if (outsideAreaVisible) { await attest(ctx, sessionId, 'placement_rejected', principal.userRef, { note }, d.id); return { confirmed: false, reason: 'outside_area_visible', advice: 'Ask the candidate to reposition so only the approved area is visible.' }; }
      await attest(ctx, sessionId, 'placement_invigilator', principal.userRef, { note }, d.id);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'placement.confirm', targetType: 'session', targetId: sessionId, details: { deviceId: d.id } });
      await ctx.svc.waitingRoom.tryAdmit(sessionId);
      return { confirmed: true, deviceId: d.id };
    },
    async status(sessionId) {
      const d = await this.activeDevice(sessionId);
      if (!d) return { device: null, candidate: false, invigilator: false, complete: false };
      const c = await latest(ctx, sessionId, 'placement_candidate', d.id); const i = await latest(ctx, sessionId, 'placement_invigilator', d.id); const rej = await latest(ctx, sessionId, 'placement_rejected', d.id);
      const invOk = !!i && (!rej || i.at > rej.at);
      return { device: d.id, candidate: !!c, invigilator: invOk, rejected: !!rej && !invOk, complete: !!c && invOk };
    },
  }),
);
