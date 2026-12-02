import { defineService } from '../../kernel/define.js';
import {
  need,
  rows,
  one,
  put,
  nowIso,
  text,
  oneOfList,
  notFound,
  conflict,
  audit,
  ms,
  minutesOf,
  bucket,
  SEVERITIES,
} from './_g3.js';

export const VERDICTS = [
  { code: 'proportionate', label: 'Proportionate to what the record shows' },
  { code: 'too_strong', label: 'Stronger than the record supports' },
  { code: 'too_weak', label: 'Weaker than the record supports' },
  { code: 'needs_discussion', label: 'Needs a conversation with the invigilator' },
];

export default defineService(
  {
    code: 'PRO-G3-DSK-260',
    key: 'g3SupInterventionReview',
    name: 'Intervention Proportionality Review',
    status: 'ui_untested',
    limitations:
      'Looks at four kinds of action: bursts of messages, waiting-room holds and refusals, declined pauses and terminations. The "factors" are plain facts about the record at the time; the suggested verdict is advice and a supervisor must record their own.',
  },
  (ctx) => {
    async function candidates(p, examId) {
      const out = [];
      const sess = new Map(
        (
          await rows(
            ctx,
            'SELECT id, student_ref, exam_id FROM proctoring_sessions WHERE institution_id=$1',
            [p.inst],
          )
        ).map((s) => [s.id, s]),
      );
      const inScope = (sid) => sess.has(sid) && (!examId || sess.get(sid).exam_id === examId);
      const alerts = bucket(
        await rows(ctx, 'SELECT session_id, severity FROM proctoring_alerts'),
        (a) => a.session_id,
      );
      const worstOf = (sid) =>
        (alerts[sid] || []).reduce(
          (m, a) => (SEVERITIES.indexOf(a.severity) > SEVERITIES.indexOf(m) ? a.severity : m),
          'info',
        );

      const warns = bucket(
        await rows(ctx, 'SELECT session_id, sent_by, created_at FROM warnings'),
        (w) => `${w.session_id}|${w.sent_by}`,
      );
      for (const [key, list] of Object.entries(warns)) {
        const [sid, by] = key.split('|');
        if (!inScope(sid) || list.length < 3) continue;
        out.push({
          kind: 'warning_burst',
          id: key,
          sessionId: sid,
          actor: by,
          at: list[list.length - 1].created_at,
          summary: `${list.length} messages sent to one candidate`,
          factors: { messages: list.length, worstAlert: worstOf(sid) },
          suggested: SEVERITIES.indexOf(worstOf(sid)) >= 2 ? 'proportionate' : 'too_strong',
        });
      }
      for (const w of await rows(
        ctx,
        "SELECT * FROM b8_waiting_decisions WHERE action IN ('refuse','hold')",
      )) {
        if (!inScope(w.session_id)) continue;
        out.push({
          kind: `waiting_${w.action}`,
          id: w.id,
          sessionId: w.session_id,
          actor: w.actor,
          at: w.at,
          summary: `Waiting room: ${w.action}. Reason: ${w.reason}`,
          factors: { action: w.action, reasonLength: w.reason.length },
          suggested:
            w.action === 'refuse' && w.reason.length < 25 ? 'needs_discussion' : 'proportionate',
        });
      }
      for (const r of await rows(ctx, "SELECT * FROM pause_requests WHERE status='denied'")) {
        if (!inScope(r.session_id)) continue;
        out.push({
          kind: 'pause_denied',
          id: r.id,
          sessionId: r.session_id,
          actor: r.decided_by,
          at: r.decided_at,
          summary: `A ${r.kind} pause was declined: ${r.decision_note || 'no reason recorded'}`,
          factors: { kind: r.kind, hadReason: !!r.decision_note },
          suggested:
            r.kind === 'welfare'
              ? 'needs_discussion'
              : r.decision_note
                ? 'proportionate'
                : 'needs_discussion',
        });
      }
      for (const e of await rows(
        ctx,
        "SELECT id, session_id, payload, occurred_at FROM proctoring_events WHERE type='session_terminated'",
      )) {
        if (!inScope(e.session_id)) continue;
        const prior =
          (warns &&
            Object.entries(warns)
              .filter(([k]) => k.startsWith(`${e.session_id}|`))
              .reduce((n, [, l]) => n + l.length, 0)) ||
          0;
        const worst = worstOf(e.session_id);
        const thin = prior === 0 && SEVERITIES.indexOf(worst) < 3;
        out.push({
          kind: 'termination',
          id: e.id,
          sessionId: e.session_id,
          actor:
            (typeof e.payload === 'string' ? JSON.parse(e.payload) : e.payload)?.by || 'system',
          at: e.occurred_at,
          summary: 'The attempt was ended',
          factors: { messagesBefore: prior, worstAlert: worst },
          suggested: thin ? 'too_strong' : 'proportionate',
        });
      }
      return out
        .map((c) => ({
          ...c,
          studentRef: sess.get(c.sessionId).student_ref,
          examId: sess.get(c.sessionId).exam_id,
        }))
        .sort((a, b) => ms(b.at) - ms(a.at));
    }

    return {
      verdicts: () => VERDICTS,

      async list(p, { examId = null, onlyUnreviewed = false } = {}) {
        need(ctx, p, 'oversight.view');
        const all = await candidates(p, examId);
        const done = new Map(
          (await rows(ctx, 'SELECT * FROM g3_intervention_reviews')).map((r) => [
            `${r.source_kind}|${r.source_id}`,
            r,
          ]),
        );
        let items = all.map((c) => {
          const r = done.get(`${c.kind}|${c.id}`);
          return {
            ...c,
            review: r && { verdict: r.verdict, by: r.reviewer, note: r.note, at: r.at },
          };
        });
        if (onlyUnreviewed) items = items.filter((i) => !i.review);
        return {
          items,
          unreviewed: items.filter((i) => !i.review).length,
          flagged: items.filter((i) => !i.review && i.suggested !== 'proportionate').length,
          verdicts: VERDICTS,
        };
      },

      async review(p, { kind, id, verdict, note } = {}) {
        need(ctx, p, 'oversight.view');
        const code = oneOfList(
          verdict,
          VERDICTS.map((v) => v.code),
          'verdict',
        );
        const body = text(note, 'note', { min: 15, max: 600 });
        const c = (await candidates(p, null)).find((x) => x.kind === kind && x.id === id);
        if (!c) throw notFound('That action was not found');
        if (c.actor === p.userRef)
          throw conflict('You cannot review your own action.', 'own_action');
        const have = await one(
          ctx,
          'SELECT id FROM g3_intervention_reviews WHERE source_kind=$1 AND source_id=$2',
          [kind, id],
        );
        if (have) throw conflict('This action has already been reviewed.', 'already_reviewed');
        const rid = await put(ctx, 'g3_intervention_reviews', {
          source_kind: kind,
          source_id: id,
          session_id: c.sessionId,
          reviewer: p.userRef,
          verdict: code,
          note: body,
          factors: c.factors,
          at: nowIso(ctx),
        });
        await audit(ctx, p, 'desk.intervention_review', 'session', c.sessionId, {
          kind,
          verdict: code,
        });
        return {
          id: rid,
          verdict: code,
          agreedWithAdvice: code === c.suggested,
          minutesSince: minutesOf(ctx.clock.now() - ms(c.at)),
        };
      },
    };
  },
);
