import { defineService } from '../../kernel/define.js';
import {
  need,
  oneScoped,
  rows,
  one,
  put,
  nowIso,
  text,
  oneOfList,
  badRequest,
  notFound,
  ms,
  minutesOf,
  policyOf,
} from './_g3.js';
import { loadSession } from '../../kernel/loaders.js';

export const DENY_REASONS = [
  { code: 'limit_reached', label: 'The pause allowance for this exam is used up' },
  { code: 'not_needed', label: 'A pause would not help with this' },
  { code: 'use_message', label: 'I will message you instead' },
  { code: 'emergency_route', label: 'Please use the emergency button if this is urgent' },
  { code: 'other', label: 'Another reason (explain)' },
];

export default defineService(
  {
    code: 'PRO-G3-DSK-225',
    key: 'g3DskPauseDecision',
    name: 'Pause Request Decision Guide',
    status: 'ui_untested',
    limitations:
      "The suggestion is advice built from the exam policy and the kind of request. The person decides and may disagree; when they do, the record says so. The candidate's own wording is shown unedited.",
  },
  (ctx) => {
    async function guideFor(p, rid) {
      const r = await one(ctx, 'SELECT * FROM pause_requests WHERE id=$1', [rid]);
      if (!r) throw notFound('No such pause request');
      const s = await oneScoped(ctx, p, r.session_id);
      const pol = policyOf(s).session || {};
      const evalr = ctx.svc.pauseRules.evaluate(await loadSession(ctx, s.id), r.kind);
      const used = Number(s.pause_count || 0);
      const connection = await one(
        ctx,
        "SELECT COUNT(*) AS n FROM proctoring_events WHERE session_id=$1 AND type IN ('heartbeat_lost','stream_lost')",
        [s.id],
      );
      const reasons = [];
      let suggestion = 'approve';
      if (r.status !== 'pending') suggestion = 'none';
      else if (!evalr.allowed) {
        suggestion = 'deny';
        reasons.push(
          evalr.reason === 'pause_limit_reached'
            ? `They have already paused ${used} time${used === 1 ? '' : 's'}, which is the limit.`
            : evalr.reason === 'pause_not_allowed'
              ? "Pausing is not allowed under this exam's policy."
              : `A pause is not possible while the session is ${s.state}.`,
        );
      } else if (r.kind === 'welfare')
        reasons.push(
          'A welfare pause does not use up their allowance. Approve unless there is a clear reason not to.',
        );
      else if (r.kind === 'accessibility')
        reasons.push(
          'An accessibility pause is usually part of an arrangement. Check the arrangements card before declining.',
        );
      else if (Number(connection?.n) > 0)
        reasons.push(
          `There were ${connection.n} connection drop${Number(connection.n) === 1 ? '' : 's'} in this session, which supports a technical pause.`,
        );
      else reasons.push('Nothing in the record argues against it.');
      return { r, s, pol, evalr, used, suggestion, reasons };
    }

    return {
      denyReasons: () => DENY_REASONS,

      async guide(p, requestId) {
        need(ctx, p, 'live.board.view');
        const { r, s, pol, evalr, used, suggestion, reasons } = await guideFor(p, requestId);
        const left = s.deadline_at ? Math.max(0, ms(s.deadline_at) - ctx.clock.now()) : null;
        return {
          requestId,
          sessionId: s.id,
          studentRef: s.student_ref,
          kind: r.kind,
          candidateSaid: r.reason,
          status: r.status,
          waitingMinutes: minutesOf(ctx.clock.now() - ms(r.requested_at)),
          session: { state: s.state, timeLeftMinutes: left === null ? null : minutesOf(left) },
          allowance: {
            used,
            max: pol.maxPauses ?? null,
            maxPauseMinutes: pol.maxPauseMinutes ?? null,
            counts: r.kind !== 'welfare',
          },
          allowed: evalr.allowed,
          suggestion,
          because: reasons,
          denyReasons: DENY_REASONS,
          note: 'This is advice. You decide, and the candidate reads your reason if you decline.',
        };
      },

      async decide(p, requestId, { approve, quickReason = null, note = null } = {}) {
        if (typeof approve !== 'boolean')
          throw badRequest('approve must be true or false', { fields: ['approve'] });
        need(ctx, p, 'pause.decide', 'pause.decide.assigned');
        const g = await guideFor(p, requestId);
        let finalNote = text(note, 'note', { required: false, max: 300 });
        if (!approve) {
          const code = oneOfList(
            quickReason,
            DENY_REASONS.map((d) => d.code),
            'quickReason',
          );
          const label = DENY_REASONS.find((d) => d.code === code).label;
          if (code === 'other' && finalNote.length < 5)
            throw badRequest(
              'Explain why you are declining',
              { fields: ['note'] },
              'note_required',
            );
          finalNote = finalNote ? `${label}. ${finalNote}` : label;
        }
        const out = await ctx.svc.b8InvPause.decide(p, requestId, {
          approve,
          note: finalNote || null,
        });
        await put(ctx, 'g3_pause_decisions', {
          request_id: requestId,
          session_id: g.s.id,
          actor: p.userRef,
          decision: approve ? 'approved' : 'denied',
          quick_reason: quickReason,
          advisory: {
            suggestion: g.suggestion,
            because: g.reasons,
            overrode: g.suggestion !== 'none' && (g.suggestion === 'approve') !== approve,
          },
          at: nowIso(ctx),
        });
        return {
          ...out,
          overrodeAdvice: g.suggestion !== 'none' && (g.suggestion === 'approve') !== approve,
        };
      },

      /** Decisions on pause requests, with whether the person went against the advice. Supervisors only. */
      async recent(p) {
        need(ctx, p, 'oversight.view');
        const list = await rows(
          ctx,
          `SELECT d.* FROM g3_pause_decisions d JOIN proctoring_sessions s ON s.id=d.session_id WHERE s.institution_id=$1 ORDER BY d.at DESC LIMIT 100`,
          [p.inst],
        );
        return {
          items: list.map((d) => ({
            id: d.id,
            requestId: d.request_id,
            sessionId: d.session_id,
            by: d.actor,
            decision: d.decision,
            quickReason: d.quick_reason,
            at: d.at,
            advisory: typeof d.advisory === 'string' ? JSON.parse(d.advisory) : d.advisory,
          })),
        };
      },
    };
  },
);
