import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-INT-001', key: 'browserProfile', name: 'Browser Capability Profile', status: 'built' },
  (ctx) => ({
    /** The record of what this client could do at preflight: parsed browser, OS, SEB claim, the capability report and the resulting decision. Frozen with the session. */
    async forSession(sessionId) {
      const s = (await ctx.db.query('SELECT user_agent, preflight, policy_snapshot FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      const pf = pj(s.preflight, null);
      const ua = s.user_agent || '';
      return {
        browser: ctx.svc.clientVersions.evaluate(ua, pj(s.policy_snapshot)).browser, seb: ctx.svc.sebDetection.detect({ 'user-agent': ua }),
        evaluatedAt: pf?.at ?? null, features: pf?.caps?.features ?? null, uplinkKbps: pf?.caps?.uplinkKbps ?? null, flags: pf?.caps?.flags ?? [],
        decision: pf ? { canEnter: pf.decision.canEnter, active: pf.decision.active, limitations: pf.decision.limitations, blocking: pf.decision.blocking } : null,
      };
    },
    /** Aggregate for the device-compatibility view: how many sessions had each feature supported. */
    async summary(institutionId, examId = null) {
      const rows = (await ctx.db.query(`SELECT preflight FROM proctoring_sessions WHERE institution_id=$1 ${examId ? 'AND exam_id=$2' : ''}`, examId ? [institutionId, examId] : [institutionId])).rows;
      const tally = {}; let n = 0;
      for (const r of rows) { const f = pj(r.preflight, null)?.caps?.features; if (!f) continue; n++; for (const [k, v] of Object.entries(f)) { const t = (tally[k] ||= { supported: 0, unsupported: 0 }); v.supported ? t.supported++ : t.unsupported++; } }
      return { sessionsWithPreflight: n, features: tally };
    },
  }),
);
