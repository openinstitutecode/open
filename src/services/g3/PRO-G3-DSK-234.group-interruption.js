import { defineService } from '../../kernel/define.js';
import {
  need,
  rows,
  one,
  put,
  insert,
  nowIso,
  text,
  oneOfList,
  badRequest,
  conflict,
  notFound,
  scopedSessions,
  audit,
  loadExam,
  ms,
  minutesOf,
} from './_g3.js';

export const CAUSES = [
  { code: 'power_cut', label: 'Power cut at the venue' },
  { code: 'internet_outage', label: 'Internet outage' },
  { code: 'platform_problem', label: 'Problem with the exam platform' },
  { code: 'fire_alarm', label: 'Fire alarm or evacuation' },
  { code: 'noise_disturbance', label: 'Noise or disturbance' },
  { code: 'other', label: 'Another cause (explain)' },
];
const MAX_MEMBERS = 200;

export default defineService(
  {
    code: 'PRO-G3-DSK-234',
    key: 'g3DskGroupInterruption',
    name: 'Group Interruption Event',
    status: 'ui_untested',
    limitations:
      'Opens one interruption on every chosen session, linked to one group, and closes them together. It records the cause and the time; it does not decide time credit. Credit is still decided per candidate through the ordinary process.',
  },
  (ctx) => ({
    causes: () => CAUSES,

    async open(p, examId, { sessionIds, cause, note } = {}) {
      need(ctx, p, 'interruption.record', 'interruption.record.assigned');
      await loadExam(ctx, p, examId);
      const code = oneOfList(
        cause,
        CAUSES.map((c) => c.code),
        'cause',
      );
      const body = text(note, 'note', {
        required: code === 'other',
        min: code === 'other' ? 10 : 1,
        max: 300,
      });
      if (!Array.isArray(sessionIds) || sessionIds.length < 2)
        throw badRequest(
          'A group event needs at least two candidates. For one candidate, record an ordinary interruption.',
          { fields: ['sessionIds'] },
          'group_too_small',
        );
      if (sessionIds.length > MAX_MEMBERS)
        throw badRequest(`At most ${MAX_MEMBERS} candidates in one event`, {
          fields: ['sessionIds'],
        });
      const live = await scopedSessions(ctx, p, {
        examId,
        states: ['admitted', 'active', 'paused', 'locked', 'disconnected', 'waiting'],
      });
      const liveIds = new Set(live.map((s) => s.id));
      const missing = sessionIds.filter((id) => !liveIds.has(id));
      if (missing.length)
        throw badRequest(
          `${missing.length} of those sessions are not live or not yours`,
          { fields: ['sessionIds'] },
          'not_in_scope',
        );
      const label = CAUSES.find((c) => c.code === code).label;
      const now = nowIso(ctx);
      const groupId = await put(ctx, 'g3_interruption_groups', {
        exam_id: examId,
        kind: 'group_event',
        cause: code,
        note: body || null,
        actor: p.userRef,
        started_at: now,
        ended_at: null,
        member_count: sessionIds.length,
      });
      for (const sid of sessionIds) {
        const iid = await ctx.svc.interruptions.open(sid, `group:${code}`, p.userRef);
        await insert(ctx, 'g3_interruption_group_members', {
          group_id: groupId,
          session_id: sid,
          interruption_id: iid,
        });
        await ctx.svc.interruptions
          .annotate(p, sid, iid, `${label}${body ? `: ${body}` : ''}`)
          .catch(() => {});
      }
      await audit(ctx, p, 'desk.group_interruption_open', 'exam', examId, {
        groupId,
        cause: code,
        members: sessionIds.length,
      });
      return { id: groupId, members: sessionIds.length, cause: code, label };
    },

    async close(p, groupId, { note } = {}) {
      need(ctx, p, 'interruption.record', 'interruption.record.assigned');
      const g = await one(ctx, 'SELECT * FROM g3_interruption_groups WHERE id=$1', [groupId]);
      if (!g) throw notFound('No such group event');
      await loadExam(ctx, p, g.exam_id);
      if (g.ended_at) throw conflict('This group event is already closed.', 'already_closed');
      const closing = text(note, 'note', { required: false, max: 300 });
      const members = await rows(
        ctx,
        'SELECT session_id FROM g3_interruption_group_members WHERE group_id=$1',
        [groupId],
      );
      const results = [];
      for (const m of members) {
        const r = await ctx.svc.interruptions.close(m.session_id, `group:${g.cause}`, {
          action: closing || 'Group event ended',
        });
        results.push({
          sessionId: m.session_id,
          durationMinutes: r ? minutesOf(r.durationMs) : null,
        });
      }
      await ctx.db.query('UPDATE g3_interruption_groups SET ended_at=$1 WHERE id=$2', [
        nowIso(ctx),
        groupId,
      ]);
      await audit(ctx, p, 'desk.group_interruption_close', 'exam', g.exam_id, { groupId });
      return { id: groupId, closed: results.length, results };
    },

    async list(p, examId = null) {
      need(ctx, p, 'live.board.view');
      const list = await rows(
        ctx,
        `SELECT g.* FROM g3_interruption_groups g JOIN portal_exams e ON e.exam_id=g.exam_id WHERE e.institution_id=$1 ${examId ? 'AND g.exam_id=$2' : ''} ORDER BY g.started_at DESC LIMIT 50`,
        examId ? [p.inst, examId] : [p.inst],
      );
      return {
        items: list.map((g) => ({
          id: g.id,
          examId: g.exam_id,
          cause: g.cause,
          label: CAUSES.find((c) => c.code === g.cause)?.label || g.cause,
          note: g.note,
          by: g.actor,
          startedAt: g.started_at,
          endedAt: g.ended_at,
          members: g.member_count,
          open: !g.ended_at,
          openMinutes: g.ended_at ? null : minutesOf(ctx.clock.now() - ms(g.started_at)),
        })),
      };
    },
  }),
);
