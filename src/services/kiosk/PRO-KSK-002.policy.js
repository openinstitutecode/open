import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { j, pj, iso } from '../../kernel/util.js';

const MAX_OVERRIDE_BYTES = 8000;

export default defineService(
  { code: 'PRO-KSK-002', key: 'kioskPolicy', name: 'Kiosk Policy Builder', status: 'built' },
  (ctx) => ({
    /** The kiosk-specific override stored for an exam (or {}). */
    async override(examId) {
      const r = (await ctx.db.query('SELECT policy FROM kiosk_policy_overrides WHERE exam_id=$1', [examId])).rows[0];
      return r ? pj(r.policy, {}) : {};
    },

    async setOverride(principal, examId, policy) {
      await ctx.svc.rbac.authorize(principal, 'policy.edit');
      if (!policy || typeof policy !== 'object' || Array.isArray(policy)) throw badRequest('policy object required');
      if (JSON.stringify(policy).length > MAX_OVERRIDE_BYTES) throw badRequest('policy override is too large');
      if (policy.mode !== undefined && policy.mode !== 'enforce') throw badRequest('Exam overrides cannot switch the kiosk to monitor mode', null, 'override_forbidden');
      if (policy.exit && policy.exit.requireToken === false) throw badRequest('exit.requireToken cannot be disabled', null, 'override_forbidden');
      const exam = (await ctx.db.query('SELECT exam_id FROM portal_exams WHERE exam_id=$1', [examId])).rows[0];
      if (!exam) throw badRequest('unknown exam');
      const now = ctx.nowIso();
      const had = (await ctx.db.query('SELECT exam_id FROM kiosk_policy_overrides WHERE exam_id=$1', [examId])).rows[0];
      if (had) await ctx.db.query('UPDATE kiosk_policy_overrides SET policy=$1, updated_by=$2, updated_at=$3 WHERE exam_id=$4', [j(policy), principal.userRef, now, examId]);
      else await ctx.db.query('INSERT INTO kiosk_policy_overrides (exam_id, policy, updated_by, updated_at) VALUES ($1,$2,$3,$4)', [examId, j(policy), principal.userRef, now]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'kiosk.policy.set', targetType: 'exam', targetId: examId, details: { keys: Object.keys(policy) } });
      return { examId, applied: true, appliesToNewSessions: true };
    },

    /**
     * What the kiosk is told to enforce: the session's frozen lockdown block (so the policy cannot change mid-exam) with the exam's
     * kiosk override laid over `lockdown.kiosk`. Returns { lockdown, profile } for the kiosk's own buildPolicy().
     */
    async forSession(session) {
      const settings = pj(session.policy_snapshot, {});
      const lockdown = JSON.parse(JSON.stringify(settings.lockdown || {}));
      const ov = await this.override(session.exam_id);
      lockdown.kiosk = { ...(ov || {}), ...(lockdown.kiosk || {}) };
      return { lockdown, profile: session.profile };
    },

    async mediaPolicy(session) {
      const s = pj(session.policy_snapshot, {});
      return { webcam: s.webcam?.mode || 'off', microphone: s.microphone?.mode || 'off', screen: s.screen?.mode || 'off' };
    },

    stamp: () => iso(ctx.clock.now()),
  }),
);
