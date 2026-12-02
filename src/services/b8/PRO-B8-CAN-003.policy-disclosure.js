import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-003', key: 'b8CanDisclosure', name: "Policy Disclosure", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** What will be recorded, why, who can see it, for how long, and the candidate's rights: generated from the settings that apply, so the disclosure always matches what happens. */
    async disclosure(p, sessionId) {
      const s = await candSession(ctx, p, sessionId); const pol = policyOf(s); const on = (m) => m && m !== 'off'; const collected = []; if (on(pol.webcam?.mode)) collected.push({ what: 'Video or still pictures from your camera', why: 'To check that the person taking the exam is you and that you are alone' }); if (on(pol.screen?.mode)) collected.push({ what: 'Your screen', why: 'To check that only permitted material is used' }); if (on(pol.audio?.mode)) collected.push({ what: 'Sound level and, if speech is detected, a short recording', why: 'To notice other voices in the room' }); if (on(pol.secondaryCamera?.mode)) collected.push({ what: 'Video from a second camera', why: 'To see your desk and hands' }); collected.push({ what: 'Technical information (browser, connection, when you were active)', why: 'To run the exam and help if something fails' });
      const retention = await one(ctx, "SELECT days FROM retention_classes WHERE kind='routine' LIMIT 1").catch(() => null); const consent = await one(ctx, 'SELECT notice_version,accepted_at FROM consents WHERE session_id=$1 ORDER BY accepted_at DESC LIMIT 1', [sessionId]); const ai = !!pol.ai?.enabled;
      return { sessionId, collected, whoCanSee: 'Authorised invigilators and reviewers of your institution, each time for a stated reason. Every viewing is logged.', automated: ai ? 'Software may flag moments for a person to look at. It never decides anything: only a trained person can reach a finding, and you can respond before one is made.' : 'No automated flagging is used for your attempt.', keptFor: retention ? `${retention.days} days unless an investigation or appeal needs it longer` : 'For the period set in your institution\'s retention policy', yourRights: ['See the information held about you', 'Ask for a correction', 'Explain any concern raised about your attempt', 'Appeal a finding', 'Complain to the Office of the Data Protection Commissioner'], contact: ctx.config.channels?.supportEmail || 'your examinations office', acceptedAt: consent?.accepted_at || null, noticeVersion: consent?.notice_version || null };
    },
  }),
);
