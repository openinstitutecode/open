import { defineService } from '../../kernel/define.js';
import { conflict } from '../../kernel/errors.js';
import { iso, j, ms, pj, uuid } from '../../kernel/util.js';
import { loadSession } from '../../kernel/loaders.js';

export default defineService(
  { code: 'PRO-SES-002', key: 'waitingRoom', name: 'Secure Waiting Room', status: 'built' },
  (ctx) => ({
    /**
     * Candidate enters: eligibility → frozen policy snapshot → session in 'waiting'. Re-entry returns the existing
     * live session (no duplicate attempts). A roster identity check is recorded as passed immediately.
     */
    async enter(principal, examId, { ip = null, userAgent = null } = {}) {
      const elig = await ctx.svc.eligibility.check(principal, examId);
      if (!elig.ok) throw conflict(`Cannot enter examination: ${elig.reason}`, elig.reason, elig);
      if (elig.resumeSessionId) return { sessionId: elig.resumeSessionId, resumed: true };
      await ctx.svc.b6MaintenanceStatus?.assertNewSessionsAllowed(); // a running attempt is never touched; only a NEW start can be refused (PRO-B6-OPS-007)

      const snap = await ctx.svc.policySnapshot.build({ institutionId: principal.inst, examId, studentRef: principal.studentRef });
      const id = uuid();
      const now = ctx.nowIso();
      const extra = (elig.roster?.extraMinutes || 0) + snap.extraMinutes;
      await ctx.db.tx(async () => {
        await ctx.db.query(
          `INSERT INTO proctoring_sessions (id, institution_id, exam_id, student_ref, attempt_no, state, profile, policy_snapshot, policy_hash, policy_sources, client_ip, user_agent, extra_minutes, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,'waiting',$6,$7,$8,$9,$10,$11,$12,$13,$13)`,
          [id, principal.inst, examId, principal.studentRef, elig.attemptNo, snap.profile, j(snap.settings), snap.hash, j(snap.sources), ip, userAgent, extra, now]);
        await ctx.svc.streams.expect(id, snap.settings);
      });
      await ctx.record(id, { type: 'session_created', payload: { attemptNo: elig.attemptNo, policyHash: snap.hash, profile: snap.profile } });
      const session = await loadSession(ctx, id);
      await ctx.svc.identityStatus.open(session, 'roster');
      for (const m of snap.settings.identity.methods) if (m !== 'roster') await ctx.svc.identityStatus.open(session, m);
      return { sessionId: id, resumed: false, checklist: ctx.svc.readiness.build(snap.settings), warnings: snap.warnings };
    },

    /** Evaluates every admission requirement from stored artefacts; admits only if all are satisfied. */
    async requirements(session) {
      const settings = pj(session.policy_snapshot);
      const out = [];
      const req = (id, ok, detail) => out.push({ id, ok, detail });
      req('consent', await ctx.svc.consents.has(session.id), 'Monitoring notice acknowledged');
      const pre = pj(session.preflight);
      const fresh = pre && ctx.clock.now() - pre.at <= settings.session.preflightFreshnessMin * 60000;
      req('preflight', !!(pre && fresh && pre.decision?.canEnter), pre ? (fresh ? (pre.decision.canEnter ? 'ok' : 'blocked: ' + pre.decision.blocking.map((b) => b.feature).join(', ')) : 'stale; run again') : 'not run');
      const id = await ctx.svc.identityStatus.satisfied(session);
      req('identity', id.ok, id.ok ? 'ok' : `pending: ${id.missing.join(', ')}`);
      if (settings.identity.stepUp) req('step_up', await ctx.svc.stepUp.passed(session.id), 'Additional verification');
      if (settings.lockdown.mode === 'seb') {
        const v = (await ctx.db.query("SELECT id FROM proctoring_events WHERE session_id=$1 AND type='seb_verified' LIMIT 1", [session.id])).rows[0];
        req('seb', !!v, 'Safe Exam Browser verified server-side');
      }
      if (settings.lockdown.kiosk?.required) req('kiosk', await ctx.svc.kioskPreflight.passedRecently(session.id, settings.session.preflightFreshnessMin), 'Exam kiosk system check passed');
      if (settings.secondaryCamera.mode === 'required') req('secondary_camera', await ctx.svc.pairing.hasActiveSecondary(session.id), 'Second camera paired');
      if (settings.secondaryCamera.mode !== 'off' && settings.secondaryCamera.requireOwnershipConfirmation && await ctx.svc.pairing.hasActiveSecondary(session.id)) req('device_ownership', await ctx.svc.deviceOwnership.confirmedFor(session.id), 'Second device confirmed as the candidate\'s own');
      if (settings.webcam.requirePreview && settings.webcam.mode !== 'off') req('camera_preview', await ctx.svc.candidatePreview.confirmed(session.id), 'Candidate confirmed the camera preview');
      if (settings.secondaryCamera.mode !== 'off' && settings.secondaryCamera.requirePlacementPreview && await ctx.svc.pairing.hasActiveSecondary(session.id)) req('placement_preview', (await ctx.svc.placementPreview.status(session.id)).complete, 'Second-camera placement confirmed by candidate and invigilator');
      if (settings.session.alternativeRoute) req('venue_attendance', await ctx.svc.alternativeRoute.confirmed(session.id), 'Attendance at the supervised venue confirmed by staff');
      return { ok: out.every((r) => r.ok), items: out };
    },

    async tryAdmit(sessionId) {
      const s = await loadSession(ctx, sessionId);
      if (s.state !== 'waiting') return { admitted: s.state === 'admitted', state: s.state };
      const r = await this.requirements(s);
      if (!r.ok) return { admitted: false, requirements: r.items };
      const u = await ctx.db.query("UPDATE proctoring_sessions SET state='admitted', admitted_at=$1, updated_at=$1 WHERE id=$2 AND state='waiting'", [ctx.nowIso(), sessionId]);
      if (u.rowCount) await ctx.record(sessionId, { type: 'session_admitted', payload: { requirements: r.items.map((i) => i.id) } });
      return { admitted: true, requirements: r.items };
    },
  }),
);
