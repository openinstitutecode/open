import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';

const DEVICE_EVENTS = ['device_bound', 'device_paired', 'device_disconnected', 'device_replaced', 'duplicate_session'];

export default defineService(
  { code: 'PRO-2CAM-017', key: 'deviceAudit', name: 'Separate Device Audit', status: 'built' },
  (ctx) => ({
    /** Pairing, disconnection, session changes and replacement of every device of a session, in order, with the staff member who authorised a replacement. */
    async forSession(principal, sessionId) {
      await ctx.svc.rbac.authorize(principal, 'session.view', { sessionId });
      const devices = (await ctx.db.query('SELECT id, role, label, kind, status, replaced_by, bound_at, ended_at FROM proctoring_devices WHERE session_id=$1 ORDER BY bound_at', [sessionId])).rows
        .map((d) => ({ id: d.id, role: d.role, label: d.label, kind: d.kind, status: d.status, replacedBy: d.replaced_by, boundAt: ms(d.bound_at), endedAt: ms(d.ended_at) }));
      const events = (await ctx.svc.tamperLog.list(sessionId, { limit: 5000, types: DEVICE_EVENTS })).map((e) => ({ at: e.occurredAt, type: e.type, payload: e.payload }));
      const audits = (await ctx.db.query("SELECT actor, actor_role, action, details, at FROM proctoring_audit_logs WHERE target_type='session' AND target_id=$1 AND action LIKE 'device.%' ORDER BY seq", [sessionId])).rows
        .map((a) => ({ at: ms(a.at), actor: a.actor, role: a.actor_role, action: a.action }));
      return { devices, events, authorisedChanges: audits };
    },
  }),
);
