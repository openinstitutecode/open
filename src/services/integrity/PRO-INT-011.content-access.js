import { defineService } from '../../kernel/define.js';
import { conflict, forbidden } from '../../kernel/errors.js';

const ACTIONS = {
  read_questions: ['active', 'paused'],
  save_answer: ['active'],
  submit: ['active', 'disconnected'],
  heartbeat: ['active', 'paused', 'disconnected', 'locked'],
  send_events: ['active', 'paused', 'disconnected', 'locked'],
  upload_evidence: ['admitted', 'active', 'paused', 'disconnected'],
};

export default defineService(
  { code: 'PRO-INT-011', key: 'contentAccess', name: 'Exam Content Access Controls', status: 'built' },
  (ctx) => ({
    /**
     * Central server-side gate for candidate actions: the token's session/device must match the session's bound primary
     * device (or an allowed companion for evidence/events), and the action must be legal in the session's current state.
     * Answer content is never readable by another candidate: every query is scoped to the token's session id.
     */
    async guard(claims, action, { allowCompanion = false } = {}) {
      const allowed = ACTIONS[action];
      if (!allowed) throw new Error(`unknown action ${action}`);
      const s = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [claims.sid])).rows[0];
      if (!s) throw forbidden('Unknown session');
      const dev = (await ctx.db.query('SELECT id, role, status FROM proctoring_devices WHERE id=$1 AND session_id=$2', [claims.did, s.id])).rows[0];
      if (!dev || dev.status !== 'active') throw forbidden('Device is not active for this session', 'device_not_active');
      if (dev.role !== 'primary' && !(allowCompanion && ['secondary_camera', 'companion'].includes(dev.role))) throw forbidden('This device role cannot perform that action', 'device_role');
      if (!allowed.includes(s.state)) throw conflict(`"${action}" is not possible while the session is ${s.state}`, 'bad_state');
      return { session: s, device: dev };
    },
  }),
);
