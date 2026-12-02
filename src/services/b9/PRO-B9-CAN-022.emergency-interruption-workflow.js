import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound, candSession, policyOf, put, rows, one, nowIso, ms, need, audit, assertNotFinished, scopedSessions, loadSession, pseudo } from './_b9.js';

export const KINDS = ['medical', 'safety', 'power', 'family', 'other'];
const OPEN = ['open', 'acknowledged', 'ready'];
const LOCK = 'emergency_candidate:';

export default defineService(
  { code: 'PRO-B9-CAN-022', key: 'b9CanEmergency', name: 'Emergency Interruption Workflow', status: 'built',
    limitations: 'The whole flow (declare, pause without using the pause allowance, alert staff, ready to continue, staff close and resume with the lost time added back) is tested through the API and in headless Chromium. Alerting a person by SMS or pager is the notification service and was not exercised. What counts as an emergency, and whether time is added, is the examination office’s decision, not the software’s.' },
  (ctx) => {
    const MSG = { open: 'Your exam clock is paused and staff have been told. Stay where you are if you can. You do not need to explain.', acknowledged: 'A member of staff has seen your request and will contact you. Your clock stays paused.', ready: 'You told us you can continue. Staff will resume your exam shortly; your clock stays paused until they do.', closed: 'This emergency is closed.' };
    const view = async (e) => { const s = await loadSession(ctx, e.session_id); const pausedMs = e.status === 'closed' ? Number(e.paused_ms) || 0 : (s.paused_at && Number(e.paused)) ? ctx.clock.now() - ms(s.paused_at) : 0; return { id: e.id, kind: e.kind, status: e.status, declaredAt: e.declared_at, clockPaused: s.state === 'paused', pausedMs, staffSeen: !!e.acknowledged_at, readyAt: e.ready_at, closedAt: e.closed_at, resolution: e.status === 'closed' ? e.resolution : null, message: MSG[e.status] }; };
    return {
      kinds: () => KINDS,
      /** The candidate presses “I have an emergency”. The clock stops at once, without using their pause allowance, and staff are alerted. Nothing here is a misconduct signal. */
      async declare(p, sessionId, { kind, detail } = {}) {
        const s = await candSession(ctx, p, sessionId); assertNotFinished(s, 'The emergency button');
        if (!KINDS.includes(kind)) throw badRequest(`kind must be one of ${KINDS.join(', ')}`, null, 'bad_kind'); const d = detail === undefined || detail === null ? null : String(detail).trim(); if (d && d.length > 500) throw badRequest('detail must be at most 500 characters', null, 'detail_too_long');
        const dup = await one(ctx, `SELECT * FROM b9_cand_emergencies WHERE session_id=$1 AND status IN ('open','acknowledged','ready') ORDER BY declared_at DESC`, [sessionId]); if (dup) throw conflict('You already have an emergency open. Staff have been told.', 'already_declared', { id: dup.id });
        let paused = 0;
        if (['active', 'disconnected'].includes(s.state)) { await ctx.svc.pauseRules.begin(sessionId, { kind: 'welfare', countAgainstLimit: false }); paused = 1; } else if (s.state === 'paused') paused = 1;
        if (paused) await ctx.db.query('UPDATE proctoring_sessions SET lock_reason=$1 WHERE id=$2', [`${LOCK}${kind}`, sessionId]);
        const id = await put(ctx, 'b9_cand_emergencies', { session_id: sessionId, kind, detail: d, status: 'open', declared_at: nowIso(ctx), paused });
        await ctx.svc.interruptions.open(sessionId, 'candidate_emergency', p.userRef).catch(() => {});
        await ctx.record(sessionId, { type: 'candidate_emergency_declared', payload: { emergencyId: id, kind, clockPaused: !!paused } }); // the free text is deliberately not copied into the event log
        await put(ctx, 'b8_escalations', { session_id: sessionId, from_user: p.userRef, to_role: 'supervisor', reason: `Candidate emergency (${kind}); clock ${paused ? 'paused' : 'not running'}`, severity: 'urgent', status: 'open', created_at: nowIso(ctx) });
        await ctx.svc.auditLog.record({ actor: p.userRef, role: 'candidate', action: 'emergency.candidate_declare', targetType: 'session', targetId: sessionId, details: { emergencyId: id, kind, paused: !!paused } });
        return { id, status: 'open', clockPaused: !!paused, message: MSG.open, nextSteps: ['Take care of what you need to. Your time is protected.', 'Keep this page open if you can; staff can see that you asked for help.', 'When you can continue, press “I can continue”.'] };
      },
      async status(p, sessionId) { await ctx.svc.rbac.authorizeCandidate(p, sessionId); const e = await one(ctx, 'SELECT * FROM b9_cand_emergencies WHERE session_id=$1 ORDER BY declared_at DESC', [sessionId]); if (!e) return { sessionId, open: false, kinds: KINDS, message: 'No emergency has been declared for this session.' }; return { sessionId, open: OPEN.includes(e.status), ...(await view(e)) }; },
      /** “I can continue” (or “false alarm”). It asks staff to resume; it cannot resume the exam by itself. */
      async ready(p, sessionId) {
        await ctx.svc.rbac.authorizeCandidate(p, sessionId); const e = await one(ctx, `SELECT * FROM b9_cand_emergencies WHERE session_id=$1 AND status IN ('open','acknowledged') ORDER BY declared_at DESC`, [sessionId]); if (!e) throw conflict('There is no open emergency to continue from', 'no_open_emergency');
        await ctx.db.query("UPDATE b9_cand_emergencies SET status='ready', ready_at=$1 WHERE id=$2 AND status IN ('open','acknowledged')", [nowIso(ctx), e.id]); await audit(ctx, p, 'emergency.candidate_ready', 'session', sessionId, { emergencyId: e.id }); return { id: e.id, status: 'ready', message: MSG.ready };
      },
      /** Staff: emergencies in the staff member’s scope. The candidate’s free text is shown only for the detail the candidate chose to give. */
      async queue(p) {
        need(ctx, p, 'live.board.view'); const scope = await scopedSessions(ctx, p); const ids = new Set(scope.map((s) => s.id));
        const list = (await rows(ctx, `SELECT e.*, s.student_ref, s.exam_id FROM b9_cand_emergencies e JOIN proctoring_sessions s ON s.id=e.session_id WHERE e.status IN ('open','acknowledged','ready') AND s.institution_id=$1 ORDER BY e.declared_at`, [p.inst])).filter((e) => ids.has(e.session_id));
        return { items: list.map((e) => ({ id: e.id, sessionId: e.session_id, examId: e.exam_id, candidate: e.student_ref, kind: e.kind, detail: e.detail, status: e.status, waitingMs: ctx.clock.now() - ms(e.declared_at), candidateReady: e.status === 'ready' })).sort((a, b) => (b.candidateReady - a.candidateReady) || b.waitingMs - a.waitingMs) };
      },
      async acknowledge(p, id) { need(ctx, p, 'live.board.view'); const e = await one(ctx, 'SELECT * FROM b9_cand_emergencies WHERE id=$1', [id]); if (!e) throw notFound('No such emergency'); const ok = (await scopedSessions(ctx, p, { sessionId: e.session_id })).length; if (!ok) throw forbidden('This session is not in your scope'); const r = await ctx.db.query("UPDATE b9_cand_emergencies SET status='acknowledged', acknowledged_by=$1, acknowledged_at=$2 WHERE id=$3 AND status='open'", [p.userRef, nowIso(ctx), id]); if (!r.rowCount) throw conflict('Already seen or closed', 'not_open'); await audit(ctx, p, 'emergency.acknowledge', 'session', e.session_id, { emergencyId: id }); return { id, status: 'acknowledged' }; },
      /** Staff close the emergency and, by default, resume the exam: the paused time is added back to the deadline by the pause service. */
      async close(p, id, { resolution, resume = true } = {}) {
        need(ctx, p, 'session.resume', 'session.resume.assigned'); const e = await one(ctx, 'SELECT * FROM b9_cand_emergencies WHERE id=$1', [id]); if (!e) throw notFound('No such emergency'); if (!(await scopedSessions(ctx, p, { sessionId: e.session_id })).length) throw forbidden('This session is not in your scope');
        const r = String(resolution || '').trim(); if (r.length < 10) throw badRequest('Say what was done (at least 10 characters)', null, 'resolution_required'); if (e.status === 'closed') throw conflict('Already closed', 'already_closed');
        let pausedMs = 0; const s = await loadSession(ctx, e.session_id);
        if (resume && Number(e.paused) && ['paused', 'locked'].includes(s.state)) { const out = await ctx.svc.pauseRules.end(e.session_id, { by: p.userRef, reason: `candidate emergency closed: ${r.slice(0, 120)}` }); pausedMs = out.pausedMs; }
        await ctx.db.query("UPDATE b9_cand_emergencies SET status='closed', closed_by=$1, closed_at=$2, resolution=$3, paused_ms=$4 WHERE id=$5", [p.userRef, nowIso(ctx), r, pausedMs, id]);
        await ctx.svc.interruptions.close(e.session_id, 'candidate_emergency', { action: r.slice(0, 200) }).catch(() => {}); await ctx.record(e.session_id, { type: 'candidate_emergency_closed', payload: { emergencyId: id, resumed: !!(resume && Number(e.paused)), pausedMs } });
        await ctx.db.query("UPDATE b8_escalations SET status='resolved', resolved_at=$1, resolution=$2 WHERE session_id=$3 AND status<>'resolved' AND reason LIKE 'Candidate emergency%'", [nowIso(ctx), `Closed: ${r.slice(0, 200)}`, e.session_id]);
        await audit(ctx, p, 'emergency.candidate_close', 'session', e.session_id, { emergencyId: id, resumed: !!resume, pausedMs }); return { id, status: 'closed', resumed: !!(resume && Number(e.paused)), pausedMs };
      },
    };
  },
);
