import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-ADM-003', key: 'deviceCompatibility', name: 'Device Compatibility Reports', status: 'built' },
  (ctx) => ({
    /** What actually blocked candidates at preflight, by feature, browser and platform, from stored preflight decisions of real sessions. */
    async report(principal, { examId = null, sinceMs = 0 } = {}) {
      if (!ctx.svc.rbac.hasPermission(principal, 'report.view')) throw forbidden('report.view required');
      const rows = (await ctx.db.query('SELECT id, preflight, user_agent, created_at FROM proctoring_sessions WHERE institution_id=$1 AND preflight IS NOT NULL' + (examId ? ' AND exam_id=$2' : ''), examId ? [principal.inst, examId] : [principal.inst])).rows;
      const blocked = {}, browsers = {}, platforms = {}; let n = 0, cannotEnter = 0, mobile = 0, lowUplink = 0;
      for (const r of rows) {
        const p = pj(r.preflight); if (!p?.decision || p.at < sinceMs) continue;
        n++;
        const b = p.decision.browser?.name || 'unknown';
        const os = /Windows/i.test(r.user_agent || '') ? 'windows' : /Mac OS X/i.test(r.user_agent || '') ? 'macos' : /Android/i.test(r.user_agent || '') ? 'android' : /iPhone|iPad/i.test(r.user_agent || '') ? 'ios' : /Linux/i.test(r.user_agent || '') ? 'linux' : 'other';
        const bb = (browsers[b] ||= { sessions: 0, blocked: 0 }); bb.sessions++;
        const pp = (platforms[os] ||= { sessions: 0, blocked: 0 }); pp.sessions++;
        if (p.caps?.mobile) mobile++;
        if (typeof p.caps?.uplinkKbps === 'number' && p.caps.uplinkKbps < 300) lowUplink++;
        if (!p.decision.canEnter) { cannotEnter++; bb.blocked++; pp.blocked++; for (const x of p.decision.blocking || []) blocked[x.feature] = (blocked[x.feature] || 0) + 1; }
      }
      return { sessions: n, cannotEnter, blockedByFeature: blocked, byBrowser: browsers, byPlatform: platforms, mobile, lowUplink, note: 'Counts come from self-reported capability reports; a missing feature may be a browser setting or permission rather than hardware.' };
    },
  }),
);
