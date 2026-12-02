import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-005', key: 'b8CanIdentity', name: "Identity Verification Status and Recovery", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** Where the identity check stands and what the candidate can do next. Failure never ends the attempt on its own: there is always a person to ask. */
    async status(p, sessionId) {
      const s = await candSession(ctx, p, sessionId); const checks = await rows(ctx, 'SELECT id,method,status,created_at FROM identity_checks WHERE session_id=$1 ORDER BY created_at', [sessionId]); const last = checks[checks.length - 1]; const failures = checks.filter((c) => c.status === 'failed').length; const MAX = 3;
      const state = !last ? 'not_started' : last.status; const options = []; if (state === 'not_started') options.push({ action: 'start', text: 'Start the identity check' }); if (state === 'failed') { if (failures < MAX) options.push({ action: 'retry', text: `Try again (${MAX - failures} left)`, tips: ['Face the light, not a window behind you', 'Hold your ID flat so all four corners show', 'Remove glare by tilting the card'] }); options.push({ action: 'ask_person', text: 'Ask a member of staff to check you in person' }); options.push({ action: 'appeal', text: 'Say you believe the check is wrong' }); } if (state === 'pending') options.push({ action: 'wait', text: 'A person is checking. Please wait; you do not need to do anything.' });
      return { sessionId, state, label: ctx.svc.b8UxStatusLabels.label('identity', state === 'not_started' ? 'pending' : state), attempts: checks.length, failures, options, blocksStart: !['passed', 'manual_passed'].includes(state) };
    },
    async retry(p, sessionId) { const st = await this.status(p, sessionId); if (!st.options.some((o) => o.action === 'retry')) throw conflict('Retry is not available', 'retry_unavailable'); return { allowed: true, remaining: 3 - st.failures }; },
  }),
);
