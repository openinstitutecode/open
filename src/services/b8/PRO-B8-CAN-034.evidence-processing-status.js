import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-034', key: 'b8CanEvidenceStatus', name: "Evidence Processing Status", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** The candidate can see that recordings from their own attempt are being saved or kept, never the recordings. */
    async status(p, sessionId) { await ctx.svc.rbac.authorizeCandidate(p, sessionId); const ev = await rows(ctx, 'SELECT kind,state,retention_until FROM proctoring_evidence WHERE session_id=$1', [sessionId]); const kinds = {}; for (const e of ev) { const k = (kinds[e.kind] ||= { saving: 0, saved: 0, removed: 0 }); if (e.state === 'uploading') k.saving++; else if (e.state === 'sealed') k.saved++; else if (e.state === 'deleted') k.removed++; } const until = ev.map((e) => e.retention_until).filter(Boolean).sort().pop() || null; return { sessionId, kinds, anySaving: ev.some((e) => e.state === 'uploading'), allSaved: ev.length > 0 && !ev.some((e) => e.state === 'uploading'), keptUntil: until, message: ev.length ? (ev.some((e) => e.state === 'uploading') ? 'Some recordings are still being saved.' : 'Your recordings are saved securely and will be removed on the date shown unless a case needs them.') : 'No recordings were made for this session.' }; },
  }),
);
