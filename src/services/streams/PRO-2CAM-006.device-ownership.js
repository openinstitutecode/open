import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';
import { attest, latest } from '../../kernel/attest.js';

export default defineService(
  { code: 'PRO-2CAM-006', key: 'deviceOwnership', name: 'Device Ownership Confirmation', status: 'blackbox',
    limitations: 'Ownership statement and invigilator countersignature are tested, and the candidate page shows the confirmation button when a phone connects (tested in Chromium). Not run with a real phone. It is a declaration, not proof of ownership.', },
  (ctx) => ({
    async confirm(session, deviceId, { statement }) {
      if (statement !== 'this_is_my_device' && statement !== 'institution_approved_device') throw badRequest('statement must be this_is_my_device or institution_approved_device');
      const d = (await ctx.db.query("SELECT id, label FROM proctoring_devices WHERE id=$1 AND session_id=$2 AND role IN ('secondary_camera','companion') AND status='active'", [deviceId, session.id])).rows[0];
      if (!d) throw conflict('No active paired device with that id in this session', 'no_such_device');
      await attest(ctx, session.id, 'device_ownership', session.student_ref, { statement, label: d.label }, deviceId);
      await ctx.svc.waitingRoom.tryAdmit(session.id);
      return { confirmed: true, label: d.label };
    },
    async countersign(principal, sessionId, deviceId) {
      await ctx.svc.rbac.authorize(principal, 'session.view', { sessionId });
      const mine = await latest(ctx, sessionId, 'device_ownership', deviceId);
      if (!mine) throw conflict('The candidate has not confirmed this device yet', 'not_confirmed');
      if (mine.actor === principal.userRef) throw forbidden('You cannot countersign your own confirmation');
      await attest(ctx, sessionId, 'device_ownership_countersign', principal.userRef, { by: principal.userRef }, deviceId);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'device.countersign', targetType: 'session', targetId: sessionId, details: { deviceId } });
      return { countersigned: true };
    },
    /** True when the currently active secondary device has a confirmation. */
    async confirmedFor(sessionId) {
      const d = (await ctx.db.query("SELECT id FROM proctoring_devices WHERE session_id=$1 AND role='secondary_camera' AND status='active' ORDER BY bound_at DESC LIMIT 1", [sessionId])).rows[0];
      return !!d && !!(await latest(ctx, sessionId, 'device_ownership', d.id));
    },
  }),
);
