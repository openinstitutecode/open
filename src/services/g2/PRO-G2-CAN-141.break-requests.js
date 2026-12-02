import { defineService } from '../../kernel/define.js';
import {
  conflict,
  notFound,
  forbidden,
  candSession,
  oneScoped,
  scopedSessions,
  need,
  audit,
  policyOf,
  put,
  rows,
  one,
  nowIso,
  ms,
  text,
  int,
  flag,
  notify,
} from './_g2.js';

const OPEN = ['requested', 'approved', 'started'];

export default defineService(
  {
    code: 'PRO-G2-CAN-141',
    key: 'g2CanBreaks',
    name: 'Break Requests',
    status: 'ui_untested',
    limitations:
      "Staff decide every break; nothing is automatic. While a break runs without the clock stopped, the candidate is away from the camera on staff's approval and the record says so. Tested through the API with a fake clock.",
  },
  (ctx) => {
    const shape = (b) => ({
      id: b.id,
      sessionId: b.session_id,
      reason: b.reason,
      minutesRequested: Number(b.minutes_requested),
      status: b.status,
      minutesGranted: b.minutes_granted === null ? null : Number(b.minutes_granted),
      clockStops: !!Number(b.clock_stops),
      decisionNote: b.decision_note,
      createdAt: b.created_at,
      decidedAt: b.decided_at,
      startedAt: b.started_at,
      returnedAt: b.returned_at,
      dueBackAt:
        b.started_at && b.minutes_granted
          ? new Date(ms(b.started_at) + Number(b.minutes_granted) * 60000).toISOString()
          : null,
    });
    /** A break that ran past its time ends by itself, whoever looks first. */
    async function settle(b) {
      if (b.status !== 'started' || !b.minutes_granted) return b;
      if (ctx.clock.now() <= ms(b.started_at) + Number(b.minutes_granted) * 60000) return b;
      return finish(b, 'expired', 'system');
    }
    async function finish(b, status, by) {
      const now = nowIso(ctx);
      if (Number(b.clock_stops)) {
        const s = await one(ctx, 'SELECT * FROM proctoring_sessions WHERE id=$1', [b.session_id]);
        if (s?.paused_at) await ctx.svc.pauseRules.end(b.session_id, { by, reason: 'break ended' });
      }
      const paused = b.started_at ? ctx.clock.now() - ms(b.started_at) : 0;
      await ctx.db.query(
        'UPDATE g2_breaks SET status=$1, returned_at=$2, paused_ms=$3 WHERE id=$4',
        [status, now, Math.max(0, paused), b.id],
      );
      await ctx
        .record(b.session_id, { type: 'break_returned', payload: { id: b.id, by, status } })
        .catch(() => {});
      return one(ctx, 'SELECT * FROM g2_breaks WHERE id=$1', [b.id]);
    }
    async function mine(p, sessionId, id) {
      await candSession(ctx, p, sessionId);
      const b = await one(ctx, 'SELECT * FROM g2_breaks WHERE id=$1 AND session_id=$2', [
        id,
        sessionId,
      ]);
      if (!b) throw notFound('No such break');
      return b;
    }

    return {
      async list(p, sessionId) {
        await candSession(ctx, p, sessionId);
        const list = await rows(
          ctx,
          'SELECT * FROM g2_breaks WHERE session_id=$1 ORDER BY created_at DESC',
          [sessionId],
        );
        const items = [];
        for (const b of list) items.push(shape(await settle(b)));
        const pol = policyOf(await candSession(ctx, p, sessionId));
        return {
          items,
          rules: {
            allowed: pol.breaks?.allowed !== false,
            maxMinutes: pol.breaks?.maxMinutes || 10,
            maxRequests: 3,
          },
        };
      },

      async request(p, sessionId, { reason, minutes } = {}) {
        const s = await candSession(ctx, p, sessionId);
        if (s.state !== 'active')
          throw conflict('You can ask for a break only while the exam is running.', 'not_active');
        const pol = policyOf(s);
        const max = pol.breaks?.maxMinutes || 10;
        if (pol.breaks?.allowed === false)
          throw conflict(
            'Breaks are not permitted in this exam. If you need to stop for an emergency, use the emergency button.',
            'breaks_not_allowed',
          );
        const why = text(reason, 'reason', { min: 3, max: 300 });
        const mins = int(minutes, 'minutes', { min: 1, max });
        const all = await rows(ctx, 'SELECT status FROM g2_breaks WHERE session_id=$1', [
          sessionId,
        ]);
        if (all.some((b) => OPEN.includes(b.status)))
          throw conflict('You already have a break request open.', 'break_open');
        if (all.length >= 3)
          throw conflict(
            'You have used all the break requests allowed for this exam.',
            'break_limit',
          );
        const id = await put(ctx, 'g2_breaks', {
          session_id: sessionId,
          reason: why,
          minutes_requested: mins,
          status: 'requested',
          decided_by: null,
          decided_at: null,
          decision_note: null,
          minutes_granted: null,
          started_at: null,
          returned_at: null,
          paused_ms: null,
          clock_stops: 1,
          created_at: nowIso(ctx),
        });
        await ctx
          .record(sessionId, { type: 'break_requested', payload: { id, minutes: mins } })
          .catch(() => {});
        return shape(await one(ctx, 'SELECT * FROM g2_breaks WHERE id=$1', [id]));
      },

      async cancel(p, sessionId, id) {
        const b = await mine(p, sessionId, id);
        if (!['requested', 'approved'].includes(b.status))
          throw conflict('This break can no longer be cancelled.', 'break_state');
        await ctx.db.query("UPDATE g2_breaks SET status='cancelled' WHERE id=$1", [id]);
        return shape(await one(ctx, 'SELECT * FROM g2_breaks WHERE id=$1', [id]));
      },

      /** The candidate starts an approved break. The clock stops only if staff decided it should. */
      async start(p, sessionId, id) {
        const b = await settle(await mine(p, sessionId, id));
        if (b.status !== 'approved')
          throw conflict('Only an approved break can start.', 'break_state');
        const s = await candSession(ctx, p, sessionId);
        if (s.state !== 'active')
          throw conflict('The exam must be running to start a break.', 'not_active');
        if (Number(b.clock_stops))
          await ctx.svc.pauseRules.begin(sessionId, { kind: 'welfare', countAgainstLimit: false });
        await ctx.db.query("UPDATE g2_breaks SET status='started', started_at=$1 WHERE id=$2", [
          nowIso(ctx),
          id,
        ]);
        await ctx
          .record(sessionId, {
            type: 'break_started',
            payload: { id, clockStops: !!Number(b.clock_stops) },
          })
          .catch(() => {});
        return shape(await one(ctx, 'SELECT * FROM g2_breaks WHERE id=$1', [id]));
      },

      async back(p, sessionId, id) {
        const b = await settle(await mine(p, sessionId, id));
        if (b.status !== 'started') return shape(b);
        return shape(await finish(b, 'returned', p.userRef));
      },

      async decide(p, id, { approve, minutes, clockStops = true, note } = {}) {
        need(ctx, p, 'live.board.view', 'session.message');
        const b = await one(ctx, 'SELECT * FROM g2_breaks WHERE id=$1', [id]);
        if (!b) throw notFound('No such break');
        const s = await oneScoped(ctx, p, b.session_id);
        if (b.status !== 'requested')
          throw conflict('This request was already answered.', 'break_state');
        const n = text(note, 'note', { required: false, max: 300 });
        const granted = approve
          ? int(minutes === undefined ? b.minutes_requested : minutes, 'minutes', {
              min: 1,
              max: 60,
            })
          : null;
        if (!approve && !n)
          throw forbidden('Give a short reason when you decline, so the candidate understands.');
        await ctx.db.query(
          'UPDATE g2_breaks SET status=$1, decided_by=$2, decided_at=$3, decision_note=$4, minutes_granted=$5, clock_stops=$6 WHERE id=$7',
          [
            approve ? 'approved' : 'declined',
            p.userRef,
            nowIso(ctx),
            n || null,
            granted,
            flag(clockStops),
            id,
          ],
        );
        await notify(ctx, s.student_ref, {
          kind: 'break',
          title: approve ? 'Your break was approved' : 'Your break was declined',
          body: approve ? `You have ${granted} minutes. Start the break when you are ready.` : n,
          link: `#/candidate/session/${b.session_id}/exam`,
          dedupe: `break:${id}:decision`,
        });
        await ctx
          .record(b.session_id, { type: 'break_decided', payload: { id, approve: !!approve } })
          .catch(() => {});
        await audit(ctx, p, 'break.decide', 'session', b.session_id, { id, approve: !!approve });
        return shape(await one(ctx, 'SELECT * FROM g2_breaks WHERE id=$1', [id]));
      },

      async queue(p) {
        need(ctx, p, 'live.board.view');
        const ids = new Set((await scopedSessions(ctx, p)).map((s) => s.id));
        const list = (
          await rows(
            ctx,
            "SELECT * FROM g2_breaks WHERE status IN ('requested','started') ORDER BY created_at",
            [],
          )
        ).filter((b) => ids.has(b.session_id));
        const items = [];
        for (const b of list) items.push(shape(await settle(b)));
        return { items };
      },
    };
  },
);
