import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-020', key: 'b8CanRequests', name: "Pause or Extension Request", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** A pause goes through the pause rules at once. An extension cannot be given by the candidate or by software: it becomes a request for staff, with the reason recorded. */
    async pause(p, sessionId, { kind = 'technical', reason }) { const v = ctx.svc.b8UxValidation.assert('pause_request', { kind, reason }); await ctx.svc.rbac.authorizeCandidate(p, sessionId); return ctx.svc.pauseRequests.request(p, sessionId, v); },
    async extension(p, sessionId, { reason, minutes }) {
      const s = await candSession(ctx, p, sessionId); if (!['active', 'paused'].includes(s.state)) throw conflict('An extension can be requested only during the exam', 'bad_state'); const m = Number(minutes); if (!Number.isInteger(m) || m < 1 || m > 60) throw badRequest('minutes must be 1 to 60'); const r = String(reason || '').trim(); if (r.length < 10) throw badRequest('Say why (at least 10 characters)', null, 'reason_required'); if (await one(ctx, "SELECT id FROM b8_cand_requests WHERE session_id=$1 AND kind='extension' AND status='open'", [sessionId])) throw conflict('You already have an extension request waiting', 'already_requested');
      const id = await put(ctx, 'b8_cand_requests', { session_id: sessionId, kind: 'extension', detail: `${m} minutes: ${r}`.slice(0, 600), status: 'open', created_at: nowIso(ctx) }); return { id, message: 'Your request has been sent to staff. The exam clock keeps running until they decide.' };
    },
    async mine(p, sessionId) { await ctx.svc.rbac.authorizeCandidate(p, sessionId); return rows(ctx, 'SELECT id,kind,detail,status,answer,created_at,answered_at FROM b8_cand_requests WHERE session_id=$1 ORDER BY created_at DESC', [sessionId]); },
  }),
);
