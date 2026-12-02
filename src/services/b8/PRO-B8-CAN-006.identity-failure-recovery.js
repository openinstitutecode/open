import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-006', key: 'b8CanIdentityHelp', name: "Identity Failure Recovery Requests", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** After a failed check the candidate can ask for an in-person check or say the result is wrong. Either puts a person on it and the attempt is not ended. */
    async request(p, sessionId, kind, detail = '') {
      const s = await candSession(ctx, p, sessionId); if (!['in_person', 'dispute'].includes(kind)) throw badRequest('kind must be in_person or dispute'); const last = (await rows(ctx, 'SELECT id,status FROM identity_checks WHERE session_id=$1 ORDER BY created_at DESC', [sessionId]))[0]; if (!last || last.status !== 'failed') throw conflict('There is no failed identity check to ask about', 'nothing_to_recover'); const dup = await one(ctx, "SELECT id FROM b8_cand_requests WHERE session_id=$1 AND kind=$2 AND status='open'", [sessionId, `identity_${kind}`]); if (dup) return { id: dup.id, duplicate: true };
      const id = await put(ctx, 'b8_cand_requests', { session_id: s.id, kind: `identity_${kind}`, detail: String(detail).slice(0, 500) || (kind === 'in_person' ? 'Please check me in person' : 'I believe the result is wrong'), status: 'open', created_at: nowIso(ctx) }); if (kind === 'dispute') await ctx.db.query("UPDATE identity_checks SET status='appealed', updated_at=$1 WHERE id=$2 AND status='failed'", [nowIso(ctx), last.id]); return { id, message: 'A member of staff has been asked. Stay on this page; you will be told what to do.' };
    },
  }),
);
