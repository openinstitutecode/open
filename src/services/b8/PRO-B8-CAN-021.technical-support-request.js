import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-021', key: 'b8CanSupport', name: "Technical Support Request", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** The candidate asks for help; staff answer from the desk. At most three open or recent requests in ten minutes. */
    async ask(p, sessionId, { kind, detail }) { const v = ctx.svc.b8UxValidation.assert('support_request', { kind, detail }); await ctx.svc.rbac.authorizeCandidate(p, sessionId); const recent = await count(ctx, "SELECT COUNT(*) AS n FROM b8_cand_requests WHERE session_id=$1 AND kind='support' AND created_at>=$2", [sessionId, iso(ctx.clock.now() - 600000)]); if (recent >= 3) throw conflict('You have already asked three times in ten minutes; a member of staff is on their way', 'too_many_requests'); const id = await put(ctx, 'b8_cand_requests', { session_id: sessionId, kind: 'support', detail: `${v.kind}: ${v.detail}`, status: 'open', created_at: nowIso(ctx) }); return { id, message: 'Help has been requested. Stay on this page.' }; },
    async queue(p) { need(ctx, p, 'live.board.view'); const sessions = await ctx.svc.b8InvSessions.list(p, { limit: 200 }); const ids = new Set(sessions.items.map((s) => s.sessionId)); return (await rows(ctx, "SELECT id,session_id,kind,detail,created_at FROM b8_cand_requests WHERE status='open' AND kind IN ('support','extension','accessibility','identity_in_person','identity_dispute') ORDER BY created_at")).filter((r) => ids.has(r.session_id)).map((r) => ({ ...r, waitingMs: ctx.clock.now() - ms(r.created_at) })); },
    async answer(p, requestId, answer) { need(ctx, p, 'live.board.view', 'session.message'); const r = await one(ctx, "SELECT session_id FROM b8_cand_requests WHERE id=$1 AND status='open'", [requestId]); if (!r) throw notFound('No open request with that id'); await ctx.svc.b8InvSessions.list(p, { limit: 1 }); if (String(answer || '').trim().length < 3) throw badRequest('answer required'); const res = await ctx.db.query("UPDATE b8_cand_requests SET status='answered', answer=$1, answered_by=$2, answered_at=$3 WHERE id=$4 AND status='open'", [String(answer).trim().slice(0, 500), p.userRef, nowIso(ctx), requestId]); return { id: requestId, answered: !!res.rowCount }; },
  }),
);
