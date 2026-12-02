import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-017', key: 'b8CanReadiness', name: "Session Readiness Confirmation", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** The candidate says "I am ready" only when the checklist is complete; the confirmation is recorded and does not itself start the exam. */
    async confirm(p, sessionId) { const c = await ctx.svc.b8CanPreflight.checklist(p, sessionId); if (!c.ready) throw conflict('Some steps are not finished yet', 'not_ready', { remaining: c.items.filter((i) => !i.done).map((i) => i.id) }); const had = await one(ctx, "SELECT at FROM b8_cand_acks WHERE session_id=$1 AND key='ready'", [sessionId]); if (!had) await put(ctx, 'b8_cand_acks', { session_id: sessionId, key: 'ready', at: nowIso(ctx) }); return { confirmed: true, repeat: !!had }; },
  }),
);
