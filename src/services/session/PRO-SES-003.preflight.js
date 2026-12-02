import { defineService } from '../../kernel/define.js';
import { j, pj } from '../../kernel/util.js';
import { minUplinkKbps } from '../core/PRO-CORE-006.readiness-checklist.js';

export default defineService(
  { code: 'PRO-SES-003', key: 'preflight', name: 'Pre-Flight Validation', status: 'built' },
  (ctx) => ({
    /**
     * Evaluates the client's capability report against the frozen policy and stores the decision with a timestamp.
     * Nothing is reported active without evidence (PRO-CORE-008). A fresh, passing preflight is one admission requirement.
     */
    async run(session, { capabilityReport, userAgent = '' }) {
      const settings = pj(session.policy_snapshot);
      const caps = ctx.svc.capabilities.evaluate(capabilityReport, userAgent);
      const seb = settings.lockdown.mode === 'seb'
        ? !!(await ctx.db.query("SELECT id FROM proctoring_events WHERE session_id=$1 AND type='seb_verified' LIMIT 1", [session.id])).rows[0]
        : null;
      const decision = ctx.svc.degradation.decide(settings, caps, { sebOk: seb, minUplinkKbps: minUplinkKbps(settings) });
      // server-observed browser version (User-Agent) against the policy minimum (PRO-INT-006); SEB sessions are judged by the SEB gate instead
      const ver = ctx.svc.clientVersions.evaluate(userAgent, settings);
      if (!ver.ok && settings.lockdown.mode !== 'seb') { decision.blocking.push({ feature: 'browser', reason: ver.detail || ver.reason }); decision.canEnter = false; }
      decision.browser = ver.browser;
      const stored = { at: ctx.clock.now(), caps, decision };
      await ctx.db.query('UPDATE proctoring_sessions SET preflight=$1, updated_at=$2 WHERE id=$3', [j(stored), ctx.nowIso(), session.id]);
      await ctx.record(session.id, { type: 'preflight_completed', payload: { canEnter: decision.canEnter, active: decision.active, blocking: decision.blocking, limitations: decision.limitations } });
      const adm = await ctx.svc.waitingRoom.tryAdmit(session.id);
      return { ...decision, admitted: adm.admitted, requirements: adm.requirements };
    },
  }),
);
