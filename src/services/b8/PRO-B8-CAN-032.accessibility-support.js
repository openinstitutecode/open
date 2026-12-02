import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-032', key: 'b8CanAccessibility', name: "Accessibility Support Page", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    help() { return { options: [{ id: 'screen_reader', text: 'Screen readers: the exam pages work with NVDA, JAWS, VoiceOver and TalkBack. Tell us before the exam if one does not.' }, { id: 'keyboard', text: 'Everything can be done with the keyboard. Tab moves forward, Shift+Tab back, Enter or Space presses.' }, { id: 'zoom', text: 'You can enlarge the page up to 200% without losing anything.' }, { id: 'extra_time', text: 'Extra time, rest breaks or a different room are arranged by the examinations office before the exam.' }, { id: 'camera_alt', text: 'If you cannot use a camera or screen share, an alternative arrangement is possible.' }], privacy: 'You never have to give a reason to this page. Staff will ask only what they need.' }; },
    /** Asks for support. The text is checked so health detail is not collected here: the office will take it through the proper process. */
    async request(p, sessionId, { detail }) { await ctx.svc.rbac.authorizeCandidate(p, sessionId); const v = ctx.svc.b8UxValidation.assert('support_request', { kind: 'other', detail }); if (/\b(diagnos|medication|illness|disabilit|condition|surgery)\w*/i.test(v.detail)) throw badRequest('You do not need to say why. Please describe what you need, and staff will follow up privately.', null, 'no_health_detail_needed'); const id = await put(ctx, 'b8_cand_requests', { session_id: sessionId, kind: 'accessibility', detail: v.detail, status: 'open', created_at: nowIso(ctx) }); return { id, message: 'Your request has been passed to the examinations office.' }; },
  }),
);
