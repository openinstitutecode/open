import { defineService } from '../../kernel/define.js';
import { need, rows, one, ms, minutesOf, LIVE, marks, examsInScope } from './_g3.js';

export default defineService(
  {
    code: 'PRO-G3-DSK-252',
    key: 'g3SupHome',
    name: 'Supervisor Home',
    status: 'ui_untested',
    limitations:
      'A single read that gathers team load, open escalations, sessions with nobody watching, handovers nobody accepted and group events still open. It changes nothing.',
  },
  (ctx) => ({
    /** The exams a desk page can be pointed at, newest first. Open or soon-to-open ones are marked. */
    async exams(p) {
      need(ctx, p, 'live.board.view');
      const now = ctx.clock.now();
      const list = await examsInScope(ctx, p);
      return {
        items: list.slice(0, 60).map((e) => ({
          examId: e.exam_id,
          title: e.title,
          opensAt: e.opens_at,
          closesAt: e.closes_at,
          status: e.status,
          today: ms(e.opens_at) - 3 * 3600000 <= now && ms(e.closes_at) + 3 * 3600000 >= now,
        })),
      };
    },

    async summary(p) {
      need(ctx, p, 'oversight.view');
      const now = ctx.clock.now();
      const team = await ctx.svc.b8InvWorkload.dashboard(p, {});
      const escalations = await ctx.svc.b8InvEscalation.inbox(p).catch(() => []);
      const liveRows = await rows(
        ctx,
        `SELECT s.id, s.student_ref, s.exam_id, s.state FROM proctoring_sessions s
         WHERE s.institution_id=$1 AND s.state IN (${marks(LIVE, 2)})`,
        [p.inst, ...LIVE],
      );
      const watched = new Set(
        (
          await rows(ctx, 'SELECT session_id FROM invigilator_assignments WHERE ended_at IS NULL')
        ).map((r) => r.session_id),
      );
      const unwatched = liveRows.filter((s) => !watched.has(s.id));
      const handovers = await rows(
        ctx,
        'SELECT id, from_user, to_user, created_at FROM g3_handovers WHERE accepted_at IS NULL ORDER BY created_at LIMIT 20',
      );
      const groups = await rows(
        ctx,
        `SELECT g.id, g.cause, g.started_at, g.member_count FROM g3_interruption_groups g JOIN portal_exams e ON e.exam_id=g.exam_id
         WHERE g.ended_at IS NULL AND e.institution_id=$1`,
        [p.inst],
      );
      const openAlerts = await one(
        ctx,
        `SELECT COUNT(*) AS n FROM proctoring_alerts a JOIN proctoring_sessions s ON s.id=a.session_id WHERE a.status='open' AND s.institution_id=$1`,
        [p.inst],
      );
      const exams = (await examsInScope(ctx, p)).filter(
        (e) => ms(e.opens_at) - 3600000 <= now && ms(e.closes_at) + 3600000 >= now,
      );
      const old = escalations.filter((e) => e.waitingMs > 15 * 60000);
      const attention = [];
      if (unwatched.length)
        attention.push({
          kind: 'unwatched',
          text: `${unwatched.length} live session${unwatched.length === 1 ? ' has' : 's have'} nobody assigned.`,
          link: '#/desk/workload',
        });
      if (old.length)
        attention.push({
          kind: 'old_escalation',
          text: `${old.length} escalation${old.length === 1 ? ' has' : 's have'} waited more than 15 minutes.`,
          link: '#/desk/escalations',
        });
      const slow = handovers.filter((h) => now - ms(h.created_at) > 10 * 60000);
      if (slow.length)
        attention.push({
          kind: 'handover',
          text: `${slow.length} handover${slow.length === 1 ? ' is' : 's are'} still not accepted.`,
          link: '#/desk/handover',
        });
      if (groups.length)
        attention.push({
          kind: 'group_event',
          text: `${groups.length} group event${groups.length === 1 ? ' is' : 's are'} still open.`,
          link: '#/desk/interruptions',
        });
      return {
        generatedAt: new Date(now).toISOString(),
        team: {
          invigilators: team.invigilators,
          averageSessions: team.averageSessions,
          advice: team.advice,
        },
        escalations: {
          open: escalations.length,
          urgent: escalations.filter((e) => e.severity === 'urgent').length,
          oldest: escalations.reduce((m, e) => Math.max(m, minutesOf(e.waitingMs)), 0),
          items: escalations.slice(0, 8),
        },
        unwatched: unwatched.map((s) => ({
          sessionId: s.id,
          studentRef: s.student_ref,
          examId: s.exam_id,
          state: s.state,
        })),
        handoversWaiting: handovers.map((h) => ({
          id: h.id,
          from: h.from_user,
          to: h.to_user,
          waitingMinutes: minutesOf(now - ms(h.created_at)),
        })),
        groupEventsOpen: groups.map((g) => ({
          id: g.id,
          cause: g.cause,
          members: g.member_count,
          openMinutes: minutesOf(now - ms(g.started_at)),
        })),
        openAlerts: Number(openAlerts?.n || 0),
        liveSessions: liveRows.length,
        examsToday: exams.map((e) => ({
          examId: e.exam_id,
          title: e.title,
          opensAt: e.opens_at,
          closesAt: e.closes_at,
        })),
        attention,
      };
    },
  }),
);
