import { defineService } from '../../kernel/define.js';
import { ms, pj } from '../../kernel/util.js';

const COOLDOWN_MS = 5 * 60000;

const ipPrefix = (ip) => {
  if (!ip) return null;
  if (ip.includes(':')) return ip.split(':').slice(0, 4).join(':');
  return ip.split('.').slice(0, 3).join('.');
};

export default defineService(
  { code: 'PRO-INT-004', key: 'duplicateSessions', name: 'Duplicate Session Detection', status: 'built' },
  (ctx) => ({
    /**
     * Flags conflicting use of one attempt: (1) the request's device is not the bound primary device, (2) the client
     * network moved to a different /24 (/64 for IPv6) subnet mid-exam, (3) the same student is active in another exam
     * at the same time. Each kind is reported at most once per 5 minutes per session; none is a finding.
     */
    async check(session, { deviceId, ip }) {
      const found = [];
      const flag = async (reason, detail) => {
        // payload is JSONB: filter in code (text-matching JSON differs between engines: PostgreSQL normalises "a": "b" with a space)
        const recent = (await ctx.db.query("SELECT occurred_at, payload FROM proctoring_events WHERE session_id=$1 AND type='duplicate_session' ORDER BY seq DESC LIMIT 20", [session.id])).rows;
        const last = recent.find((r) => pj(r.payload)?.reason === reason);
        if (last && ctx.clock.now() - ms(last.occurred_at) < COOLDOWN_MS) return;
        await ctx.svc.integrityFailure.handle(session, { type: reason === 'device_not_bound' ? 'device_mismatch' : 'duplicate_session', detail: { reason, ...detail } });
        await ctx.record(session.id, { type: 'duplicate_session', payload: { reason, ...detail } });
        found.push(reason);
      };
      if (deviceId && session.primary_device_id && deviceId !== session.primary_device_id) await flag('device_not_bound', { requestDevice: deviceId, boundDevice: session.primary_device_id });
      if (ip && session.client_ip && ipPrefix(ip) !== ipPrefix(session.client_ip)) await flag('network_moved', { from: ipPrefix(session.client_ip), to: ipPrefix(ip) });
      const other = (await ctx.db.query("SELECT id, exam_id FROM proctoring_sessions WHERE student_ref=$1 AND id <> $2 AND state IN ('active','paused','disconnected','locked')", [session.student_ref, session.id])).rows[0];
      if (other) await flag('concurrent_other_exam', { otherSession: other.id });
      return found;
    },
  }),
);
