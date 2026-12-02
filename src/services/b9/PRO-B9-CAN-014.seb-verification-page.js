import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, candSession, policyOf, put, rows, one, nowIso, ms, assertNotFinished, recentCount, pj, FINISHED } from './_b9.js';

const WINDOW_MS = 10 * 60 * 1000; const MAX_ATTEMPTS = 10;
const OS_LIST = ['windows', 'macos', 'ios'];

export default defineService(
  { code: 'PRO-B9-CAN-014', key: 'b9CanSeb', name: 'Safe Exam Browser Verification Page', status: 'blackbox',
    limitations: 'The verification itself (version and system rules, exam key and config key proof) is the existing server check, tested here with generated keys and with a headless Chromium that sends the same headers. The page has NEVER been opened inside a real Safe Exam Browser, so the hashes a real SEB sends, and the way real SEB reports its version, are not exercised.' },
  (ctx) => {
    const settingsOf = (s) => policyOf(s); const lock = (s) => settingsOf(s).lockdown || { mode: 'none' };
    return {
      /** What the candidate needs to know about Safe Exam Browser for this exam, and where they are. */
      async status(p, sessionId) {
        const s = await candSession(ctx, p, sessionId); const l = lock(s);
        if (l.mode !== 'seb') return { sessionId, required: false, state: 'not_required', message: 'This exam does not use Safe Exam Browser. Use a supported browser.' };
        const attempts = await rows(ctx, 'SELECT ok,reason,at FROM b9_seb_attempts WHERE session_id=$1 ORDER BY at DESC LIMIT 20', [sessionId]); const last = attempts[0] || null; const failures = attempts.filter((a) => !Number(a.ok)).length;
        const verified = await one(ctx, "SELECT COUNT(*) AS n FROM proctoring_events WHERE session_id=$1 AND type='seb_verified'", [sessionId]); const everVerified = Number(verified.n) > 0;
        const state = last ? (Number(last.ok) ? 'verified' : 'failed') : everVerified ? 'verified' : 'not_checked';
        return { sessionId, required: true, state, minimumVersion: l.minSebVersion || null, supportedSystems: l.allowedOs || [], last: last ? { ok: !!Number(last.ok), reason: last.reason, at: last.at, guidance: Number(last.ok) ? null : ctx.svc.sebFailure.guidance(last.reason) } : null,
          failures, supportOffered: failures >= 3, attemptsLeft: Math.max(0, MAX_ATTEMPTS - await recentCount(ctx, 'b9_seb_attempts', sessionId, WINDOW_MS)),
          message: state === 'verified' ? 'Safe Exam Browser is verified. You can continue.' : state === 'failed' ? ctx.svc.sebFailure.guidance(last.reason) : 'Open this page from Safe Exam Browser, then press “Check now”.',
          note: 'You cannot take this exam in an ordinary browser. If Safe Exam Browser will not start, press “I have a problem” so your time is protected.' };
      },
      /** Runs the real server-side verification on the request the page itself made. The request’s headers carry what Safe Exam Browser proves; a normal browser carries none, and fails. Never downgrades the exam. */
      async verify(p, sessionId, { headers, absoluteUrl }) {
        const s = await candSession(ctx, p, sessionId); assertNotFinished(s, 'The check'); const l = lock(s);
        if (l.mode !== 'seb') return { required: false, ok: true, reason: 'lockdown_not_required', message: 'This exam does not use Safe Exam Browser.' };
        if (await recentCount(ctx, 'b9_seb_attempts', sessionId, WINDOW_MS) >= MAX_ATTEMPTS) throw conflict('Too many checks in ten minutes. Wait a few minutes or press “I have a problem”.', 'too_many_checks');
        const r = await ctx.svc.sebVerification.verify({ session: s, headers, absoluteUrl });
        await put(ctx, 'b9_seb_attempts', { session_id: sessionId, ok: r.ok ? 1 : 0, reason: r.reason || null, detected: r.detected ? { version: r.detected.version, os: r.detected.os, claimsSeb: r.detected.claimsSeb } : null, at: nowIso(ctx) });
        const failures = r.ok ? 0 : Number((await one(ctx, "SELECT COUNT(*) AS n FROM proctoring_events WHERE session_id=$1 AND type='seb_verification_failed'", [sessionId])).n);
        return { required: true, ok: !!r.ok, reason: r.reason, detected: r.detected ? { version: r.detected.version, os: r.detected.os } : null, admit: !!r.ok, downgradeAllowed: false, guidance: r.ok ? null : ctx.svc.sebFailure.guidance(r.reason), supportOffered: !r.ok && failures >= 3, message: r.ok ? 'Safe Exam Browser is verified.' : ctx.svc.sebFailure.guidance(r.reason) };
      },
      /** The signed link that starts Safe Exam Browser with this exam’s settings, plus the page that explains installation. */
      async launch(p, sessionId) {
        const s = await candSession(ctx, p, sessionId); assertNotFinished(s, 'The launch link'); if (lock(s).mode !== 'seb') throw conflict('This exam does not use Safe Exam Browser', 'seb_not_required');
        const link = ctx.svc.sebLaunch.buildLink(s.exam_id, s.student_ref); return { ...link, message: 'Open the first link on the computer you will sit the exam on. It works for 15 minutes.' };
      },
      /** Steps for installing and starting Safe Exam Browser on the candidate’s system, together with the exam’s own rules. */
      async instructions(p, sessionId, os) {
        const s = await candSession(ctx, p, sessionId); const o = String(os || '').toLowerCase(); if (!OS_LIST.includes(o)) throw badRequest(`os must be one of ${OS_LIST.join(', ')}`, null, 'bad_os');
        return ctx.svc.deviceInstructions.forPolicy(settingsOf(s), o);
      },
    };
  },
);
