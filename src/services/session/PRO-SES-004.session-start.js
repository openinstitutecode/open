import { defineService } from '../../kernel/define.js';
import { conflict } from '../../kernel/errors.js';
import { iso, pj } from '../../kernel/util.js';
import { loadSession } from '../../kernel/loaders.js';

export default defineService(
  { code: 'PRO-SES-004', key: 'sessionStart', name: 'Explicit Session Start', status: 'built' },
  (ctx) => ({
    /**
     * The candidate presses Start. The server re-checks every admission requirement and the time window, binds the
     * device, sets the authoritative start/deadline and issues the session token. Nothing the client says about time
     * is used.
     */
    async start(principal, sessionId, { traits = {}, label = null } = {}) {
      const s0 = await ctx.svc.rbac.authorizeCandidate(principal, sessionId);
      let s = await loadSession(ctx, s0.id);
      if (s.state === 'waiting') {
        const r = await ctx.svc.waitingRoom.tryAdmit(sessionId);
        if (!r.admitted) throw conflict('Admission requirements are not met', 'not_admitted', { requirements: r.requirements });
        s = await loadSession(ctx, sessionId);
      }
      if (s.state !== 'admitted') throw conflict(`Session cannot be started from state "${s.state}"`, 'bad_state');
      const settings = pj(s.policy_snapshot);
      const exam = (await ctx.db.query('SELECT * FROM portal_exams WHERE exam_id=$1', [s.exam_id])).rows[0];
      const w = ctx.svc.serverTiming.entryWindow(exam, settings);
      if (!w.ok) throw conflict(`Examination cannot be started: ${w.reason}`, w.reason, w);
      const re = await ctx.svc.waitingRoom.requirements(s); // preflight may have gone stale while waiting
      if (!re.ok) throw conflict('Admission requirements are no longer satisfied', 'not_admitted', { requirements: re.items });

      const bind = await ctx.svc.deviceBinding.bindPrimary(s, traits, label);
      const now = ctx.clock.now();
      const deadline = ctx.svc.serverTiming.computeDeadline({ startedAt: iso(now), durationMinutes: Number(exam.duration_minutes), extraMinutes: Number(s.extra_minutes) });
      const u = await ctx.db.query("UPDATE proctoring_sessions SET state='active', started_at=$1, deadline_at=$2, last_heartbeat_at=$1, updated_at=$1 WHERE id=$3 AND state='admitted'", [iso(now), iso(deadline), sessionId]);
      if (!u.rowCount) throw conflict('Session was started concurrently', 'bad_state');
      await ctx.record(sessionId, { type: 'session_started', payload: { deadlineAt: iso(deadline), durationMinutes: Number(exam.duration_minutes), extraMinutes: Number(s.extra_minutes) } });
      const fresh = await loadSession(ctx, sessionId);
      const tok = ctx.svc.sessionToken.issue(fresh, bind.deviceId);
      return {
        state: 'active', serverTime: now, deadlineAt: deadline, remainingMs: deadline - now,
        heartbeatSec: settings.integrity.heartbeatSec, ...tok,
        questions: (await ctx.db.query('SELECT question_ref, position FROM portal_exam_questions WHERE exam_id=$1 ORDER BY position', [s.exam_id])).rows,
      };
    },
  }),
);
