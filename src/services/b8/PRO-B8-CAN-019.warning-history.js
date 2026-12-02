import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-019', key: 'b8CanWarnings', name: "Warning History", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    async history(p, sessionId) { await ctx.svc.rbac.authorizeCandidate(p, sessionId); const list = await rows(ctx, 'SELECT id,message,severity,created_at,acknowledged_at FROM warnings WHERE session_id=$1 ORDER BY created_at DESC', [sessionId]); return { items: list.map((w) => ({ id: w.id, message: w.message, severity: w.severity, at: w.created_at, acknowledged: !!w.acknowledged_at })), unacknowledged: list.filter((w) => !w.acknowledged_at).length, note: 'A warning is a message from the invigilator. It is not a finding. You can explain any concern if one is raised later.' }; },
    async acknowledge(p, sessionId, warningId) { await ctx.svc.rbac.authorizeCandidate(p, sessionId); const r = await ctx.db.query('UPDATE warnings SET acknowledged_at=$1 WHERE id=$2 AND session_id=$3 AND acknowledged_at IS NULL', [nowIso(ctx), warningId, sessionId]); if (!r.rowCount) throw notFound('No unacknowledged warning with that id'); return { id: warningId, acknowledged: true }; },
  }),
);
