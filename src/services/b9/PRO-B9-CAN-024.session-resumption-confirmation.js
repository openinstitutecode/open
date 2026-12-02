import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound, need, audit, scopedSessions, candSession, policyOf, put, rows, one, nowIso, ms, recentCount, loadSession, FINISHED } from './_b9.js';

const WINDOW_MS = 10 * 60 * 1000; const MAX_CONFIRMS = 10; const STALE_MS = 90000;
const STAFF_ONLY = (s) => s.state === 'locked' || String(s.lock_reason || '').startsWith('emergency');

export default defineService(
  { code: 'PRO-B9-CAN-024', key: 'b9CanResume', name: 'Session Resumption Confirmation', status: 'built',
    limitations: 'Tested through the API and in headless Chromium for the three paths (connection lost then resumed on the same device, paused and waiting for staff, locked or emergency and waiting for staff), including the refusal of a different device. A real phone, a real network drop and a real browser crash were not used; the drop is simulated by ageing the heartbeat.' },
  (ctx) => {
    const kinds = ['primary_cam', 'screen', 'secondary_cam'];
    /** Which of the candidate’s feeds the server believes are down, so the page can say what to re-share. Best effort: a missing stream service means “unknown”, never “fine”. */
    const feeds = async (s) => { const pol = policyOf(s); const need = []; const want = { primary_cam: pol.webcam?.mode && pol.webcam.mode !== 'off', screen: pol.screen?.mode && pol.screen.mode !== 'off', secondary_cam: pol.secondaryCamera?.mode === 'required' }; for (const k of kinds) { if (!want[k]) continue; try { const st = await ctx.svc.streams.get(s.id, k); if (!st || st.state === 'lost') need.push(k); } catch { need.push(k); } } return need; };
    const classify = (s) => {
      const now = ctx.clock.now(); const beat = s.last_heartbeat_at ? ms(s.last_heartbeat_at) : null; const stale = beat !== null && now - beat > STALE_MS;
      if (FINISHED.includes(s.state)) return { kind: 'finished', canResume: false, who: 'nobody', why: `Your session is ${s.state}.` };
      if (['waiting', 'admitted'].includes(s.state)) return { kind: 'not_started', canResume: false, who: 'nobody', why: 'The exam has not started, so there is nothing to resume.' };
      if (s.state === 'locked') return { kind: 'locked', canResume: false, who: 'staff', why: 'A member of staff locked your exam. Only staff can unlock it.' };
      if (String(s.lock_reason || '').startsWith('emergency')) return { kind: 'emergency', canResume: false, who: 'staff', why: 'An emergency pause is in place. Staff will resume you.' };
      if (s.state === 'paused') return { kind: 'paused', canResume: false, who: 'staff', why: 'Your exam is paused. Staff resume it, and the paused time is added back to your deadline.' };
      if (s.state === 'disconnected' || stale) return { kind: 'connection_lost', canResume: true, who: 'you', why: 'Your connection dropped. You can resume on the same computer.' };
      return { kind: 'running', canResume: false, who: 'nobody', why: 'Your exam is running normally.' };
    };
    return {
      classify,
      /** What happened, who can resume, how much time is left, and what has to be fixed first. Honest about the clock in every case. */
      async status(p, sessionId) {
        const s = await candSession(ctx, p, sessionId); const c = classify(s); const rem = ctx.svc.serverTiming.remaining(s); const pendingReq = await one(ctx, "SELECT id,created_at FROM b8_cand_requests WHERE session_id=$1 AND kind='resume' AND status='open'", [sessionId]);
        const needFeeds = ['connection_lost', 'paused', 'emergency', 'locked'].includes(c.kind) ? await feeds(s) : [];
        const clock = c.kind === 'connection_lost' ? 'Your exam clock kept running while you were disconnected.' : ['paused', 'emergency', 'locked'].includes(c.kind) ? 'Your clock is stopped. The stopped time is added back to your deadline when you are resumed.' : null;
        const last = await one(ctx, 'SELECT outcome,at FROM b9_resume_confirmations WHERE session_id=$1 ORDER BY at DESC', [sessionId]);
        return { sessionId, state: s.state, kind: c.kind, canResumeYourself: c.canResume, whoCanResume: c.who, why: c.why, clockNote: clock, remainingMs: rem, awayMs: s.last_heartbeat_at && c.kind === 'connection_lost' ? ctx.clock.now() - ms(s.last_heartbeat_at) : 0, feedsToRestore: needFeeds, waitingForStaff: !!pendingReq, lastConfirmation: last ? { outcome: last.outcome, at: last.at } : null,
          checklist: ['You are on the same computer you started the exam on.', 'Your camera and screen sharing are on (the page will ask again if they are not).', 'You are ready to carry on from the same question.'], safeToLeave: 'Your answers were saved as you typed and are not lost.' };
      },
      /** The candidate confirms they have read the above and are ready. Resumes a dropped connection at once (same device only); otherwise records the request for staff. Never un-pauses or unlocks anything by itself. */
      async confirm(p, sessionId, { understood, traits = {} } = {}) {
        const s0 = await candSession(ctx, p, sessionId); if (understood !== true) throw badRequest('Confirm that you have read the information (understood must be true)', null, 'confirmation_required');
        if (await recentCount(ctx, 'b9_resume_confirmations', sessionId, WINDOW_MS) >= MAX_CONFIRMS) throw conflict('Too many attempts in ten minutes. Press “I have a problem”.', 'too_many_confirmations');
        const c = classify(s0); if (c.kind === 'finished' || c.kind === 'not_started') throw conflict(c.why, c.kind === 'finished' ? 'session_finished' : 'not_started');
        const log = async (outcome, reason, extra = {}) => { await put(ctx, 'b9_resume_confirmations', { session_id: sessionId, actor: p.userRef, outcome, reason, device_match: extra.deviceMatch === undefined ? null : extra.deviceMatch ? 1 : 0, remaining_ms: extra.remainingMs ?? null, at: nowIso(ctx) }); await ctx.record(sessionId, { type: 'resume_confirmed', payload: { outcome, kind: c.kind } }); };
        if (c.kind === 'running') { const r = await ctx.svc.recovery.resume(p, sessionId, { traits }).catch(async (e) => { if (e.code === 'device_mismatch') { await log('refused', 'device_mismatch', { deviceMatch: false }); } throw e; }); await log('resumed', 'already_running', { deviceMatch: true, remainingMs: r.remainingMs }); return { outcome: 'resumed', state: r.state, remainingMs: r.remainingMs, token: r.token, signingKey: r.signingKey, expiresAt: r.expiresAt, message: 'Welcome back. Your exam is running.' }; }
        let tokens = null;
        try { tokens = await ctx.svc.recovery.resume(p, sessionId, { traits }); } catch (e) { if (e.code === 'device_mismatch') { await log('refused', 'device_mismatch', { deviceMatch: false }); throw e; } if (!['bad_state'].includes(e.code)) throw e; }
        if (c.canResume) { await log('resumed', 'connection_lost', { deviceMatch: true, remainingMs: tokens.remainingMs }); return { outcome: 'resumed', state: tokens.state, remainingMs: tokens.remainingMs, token: tokens.token, signingKey: tokens.signingKey, expiresAt: tokens.expiresAt, clockNote: 'Your exam clock kept running while you were disconnected.', message: 'You are back in your exam. Carry on from the same question.' }; }
        const dup = await one(ctx, "SELECT id FROM b8_cand_requests WHERE session_id=$1 AND kind='resume' AND status='open'", [sessionId]);
        const id = dup?.id || await put(ctx, 'b8_cand_requests', { session_id: sessionId, kind: 'resume', detail: `Candidate is ready to continue (${c.kind})`, status: 'open', created_at: nowIso(ctx) });
        await log('needs_staff', c.kind, { deviceMatch: true, remainingMs: ctx.svc.serverTiming.remaining(await loadSession(ctx, sessionId)) });
        return { outcome: 'needs_staff', requestId: id, duplicate: !!dup, state: s0.state, who: 'staff', message: 'Staff have been told you are ready. Your exam stays paused until they resume it; the paused time is added back to your deadline.', token: tokens?.token ?? null, signingKey: tokens?.signingKey ?? null, expiresAt: tokens?.expiresAt ?? null };
      },
      /** Staff: candidates who said they are ready, in the staff member’s scope. The staff member resumes them with the ordinary resume control, then marks the request handled. */
      async queue(p) {
        need(ctx, p, 'live.board.view'); const ids = new Set((await scopedSessions(ctx, p)).map((s) => s.id));
        const list = (await rows(ctx, "SELECT r.id,r.session_id,r.detail,r.created_at,s.student_ref,s.exam_id,s.state FROM b8_cand_requests r JOIN proctoring_sessions s ON s.id=r.session_id WHERE r.kind='resume' AND r.status='open' AND s.institution_id=$1 ORDER BY r.created_at", [p.inst])).filter((r) => ids.has(r.session_id));
        return { items: list.map((r) => ({ id: r.id, sessionId: r.session_id, examId: r.exam_id, candidate: r.student_ref, sessionState: r.state, waitingMs: ctx.clock.now() - ms(r.created_at), stillStopped: ['paused', 'locked'].includes(r.state) })) };
      },
      async handled(p, id, note) {
        need(ctx, p, 'session.resume', 'session.resume.assigned'); const r = await one(ctx, "SELECT * FROM b8_cand_requests WHERE id=$1 AND kind='resume'", [id]); if (!r) throw notFound('No such resume request'); if (!(await scopedSessions(ctx, p, { sessionId: r.session_id })).length) throw forbidden('This session is not in your scope');
        const s = await loadSession(ctx, r.session_id); if (['paused', 'locked'].includes(s.state)) throw conflict('The session is still stopped. Resume it first, then mark this handled.', 'still_stopped');
        const n = String(note || '').trim(); const u = await ctx.db.query("UPDATE b8_cand_requests SET status='answered', answer=$1, answered_by=$2, answered_at=$3 WHERE id=$4 AND status='open'", [n || 'Resumed', p.userRef, nowIso(ctx), id]); if (!u.rowCount) throw conflict('Already handled', 'already_handled'); await audit(ctx, p, 'resume_request.handled', 'session', r.session_id, { id }); return { id, status: 'answered' };
      },
    };
  },
);
