import { defineService } from '../../kernel/define.js';
import {
  need,
  rows,
  one,
  put,
  nowIso,
  loadExam,
  badRequest,
  conflict,
  notFound,
  knownStaff,
  audit,
  ms,
  MINUTE,
  minutesOf,
} from './_g3.js';

const MAX_BREAK_MIN = 45;

export default defineService(
  {
    code: 'PRO-G3-DSK-266',
    key: 'g3SupCover',
    name: 'Break-Cover Scheduler',
    status: 'ui_untested',
    limitations:
      "A plan of who covers whom. It does not move any session: during the cover the covering person is expected to watch the other person's sessions, and the page tells them so. Nobody is notified automatically.",
  },
  (ctx) => {
    const shape = (s) => ({
      id: s.id,
      examId: s.exam_id,
      invigilator: s.invigilator,
      startsAt: s.starts_at,
      endsAt: s.ends_at,
      minutes: minutesOf(ms(s.ends_at) - ms(s.starts_at)),
      coverBy: s.cover_by,
      status: s.status,
    });

    /** Problems with a proposed slot: overlaps, an uncovered break while the exam runs, a cover person who is on break themselves. */
    async function problemsFor(examId, slot, ignoreId = null) {
      const out = [];
      const all = (
        await rows(ctx, "SELECT * FROM g3_cover_slots WHERE exam_id=$1 AND status<>'cancelled'", [
          examId,
        ])
      ).filter((s) => s.id !== ignoreId);
      const overlap = (a, b) => ms(a.starts_at) < ms(b.ends_at) && ms(b.starts_at) < ms(a.ends_at);
      if (all.some((s) => s.invigilator === slot.invigilator && overlap(s, slot)))
        out.push(`${slot.invigilator} already has a break at that time.`);
      if (slot.cover_by && all.some((s) => s.invigilator === slot.cover_by && overlap(s, slot)))
        out.push(`${slot.cover_by} is on a break at that time and cannot cover.`);
      if (slot.cover_by && all.some((s) => s.cover_by === slot.cover_by && overlap(s, slot)))
        out.push(`${slot.cover_by} is already covering someone then.`);
      return out;
    }

    /** Advice that does not stop a break being planned: everyone assigned to the exam would be away at once with nobody covering. */
    async function warningsFor(examId, slot, ignoreId = null) {
      if (slot.cover_by) return [];
      const all = (
        await rows(ctx, "SELECT * FROM g3_cover_slots WHERE exam_id=$1 AND status<>'cancelled'", [
          examId,
        ])
      ).filter((s) => s.id !== ignoreId);
      const overlap = (a, b) => ms(a.starts_at) < ms(b.ends_at) && ms(b.starts_at) < ms(a.ends_at);
      const people = new Set(
        (
          await rows(
            ctx,
            'SELECT DISTINCT invigilator FROM invigilator_assignments WHERE exam_id=$1 AND ended_at IS NULL',
            [examId],
          )
        ).map((r) => r.invigilator),
      );
      const away = new Set([
        slot.invigilator,
        ...all.filter((s) => overlap(s, slot) && !s.cover_by).map((s) => s.invigilator),
      ]);
      return people.size && [...people].every((u) => away.has(u))
        ? [
            'Everyone assigned to this exam would be away at once with nobody covering. Choose someone to cover before it starts.',
          ]
        : [];
    }

    return {
      async plan(p, examId) {
        need(ctx, p, 'oversight.view', 'assignment.manage');
        const exam = await loadExam(ctx, p, examId);
        const list = await rows(
          ctx,
          "SELECT * FROM g3_cover_slots WHERE exam_id=$1 AND status<>'cancelled' ORDER BY starts_at",
          [examId],
        );
        const staff = await rows(
          ctx,
          'SELECT invigilator, COUNT(*) AS n FROM invigilator_assignments WHERE exam_id=$1 AND ended_at IS NULL GROUP BY invigilator',
          [examId],
        );
        const now = ctx.clock.now();
        return {
          examId,
          title: exam.title,
          opensAt: exam.opens_at,
          closesAt: exam.closes_at,
          team: staff.map((s) => ({ invigilator: s.invigilator, sessions: Number(s.n) })),
          slots: list.map(shape),
          uncovered: list.filter((s) => !s.cover_by).map(shape),
          happeningNow: list
            .filter((s) => ms(s.starts_at) <= now && ms(s.ends_at) > now)
            .map(shape),
          maxBreakMinutes: MAX_BREAK_MIN,
        };
      },

      async add(p, examId, { invigilator, startsAt, minutes, coverBy = null } = {}) {
        need(ctx, p, 'oversight.view', 'assignment.manage');
        const exam = await loadExam(ctx, p, examId);
        const start = Date.parse(startsAt);
        if (Number.isNaN(start))
          throw badRequest('startsAt must be a time', { fields: ['startsAt'] });
        const mins = Number(minutes);
        if (!Number.isInteger(mins) || mins < 5 || mins > MAX_BREAK_MIN)
          throw badRequest(
            `A break is 5 to ${MAX_BREAK_MIN} minutes`,
            { fields: ['minutes'] },
            'bad_length',
          );
        if (start < ms(exam.opens_at) - 60 * MINUTE || start > ms(exam.closes_at))
          throw badRequest(
            'The break must fall within the exam day',
            { fields: ['startsAt'] },
            'outside_exam',
          );
        const staff = await knownStaff(ctx);
        if (!staff.has(invigilator))
          throw badRequest(
            'Nobody called that works on this desk',
            { fields: ['invigilator'] },
            'unknown_person',
          );
        if (coverBy && !staff.has(coverBy))
          throw badRequest(
            'Nobody called that works on this desk',
            { fields: ['coverBy'] },
            'unknown_person',
          );
        if (coverBy === invigilator)
          throw badRequest('Someone cannot cover their own break', { fields: ['coverBy'] });
        const slot = {
          invigilator,
          cover_by: coverBy,
          starts_at: new Date(start).toISOString(),
          ends_at: new Date(start + mins * MINUTE).toISOString(),
        };
        const problems = await problemsFor(examId, slot);
        if (problems.length) throw conflict(problems[0], 'cover_conflict', { problems });
        const id = await put(ctx, 'g3_cover_slots', {
          exam_id: examId,
          invigilator,
          starts_at: slot.starts_at,
          ends_at: slot.ends_at,
          cover_by: coverBy,
          status: coverBy ? 'covered' : 'planned',
          created_by: p.userRef,
          created_at: nowIso(ctx),
        });
        await audit(ctx, p, 'desk.cover_added', 'exam', examId, { invigilator, coverBy });
        return {
          ...shape(await one(ctx, 'SELECT * FROM g3_cover_slots WHERE id=$1', [id])),
          warnings: await warningsFor(examId, slot),
        };
      },

      async assignCover(p, slotId, { coverBy } = {}) {
        need(ctx, p, 'oversight.view', 'assignment.manage');
        const s = await one(ctx, 'SELECT * FROM g3_cover_slots WHERE id=$1', [slotId]);
        if (!s) throw notFound('No such break');
        await loadExam(ctx, p, s.exam_id);
        if (s.status === 'taken' || s.status === 'cancelled')
          throw conflict(`This break is ${s.status}.`, 'slot_closed');
        if (!(await knownStaff(ctx)).has(coverBy) || coverBy === s.invigilator)
          throw badRequest('Choose someone else who works on this desk', { fields: ['coverBy'] });
        const problems = await problemsFor(s.exam_id, { ...s, cover_by: coverBy }, slotId);
        if (problems.length) throw conflict(problems[0], 'cover_conflict', { problems });
        await ctx.db.query("UPDATE g3_cover_slots SET cover_by=$1, status='covered' WHERE id=$2", [
          coverBy,
          slotId,
        ]);
        return shape(await one(ctx, 'SELECT * FROM g3_cover_slots WHERE id=$1', [slotId]));
      },

      async setStatus(p, slotId, status) {
        need(ctx, p, 'oversight.view', 'assignment.manage', 'live.board.view');
        if (!['taken', 'cancelled'].includes(status))
          throw badRequest('status must be taken or cancelled', { fields: ['status'] });
        const s = await one(ctx, 'SELECT * FROM g3_cover_slots WHERE id=$1', [slotId]);
        if (!s) throw notFound('No such break');
        await loadExam(ctx, p, s.exam_id);
        const mine = s.invigilator === p.userRef;
        if (!mine && !ctx.svc.rbac.hasPermission(p, 'oversight.view'))
          throw badRequest(
            'Only the person on the break or a supervisor can change it',
            null,
            'not_yours',
          );
        if (status === 'taken' && !s.cover_by)
          throw conflict('Nobody is covering this break yet.', 'no_cover');
        await ctx.db.query('UPDATE g3_cover_slots SET status=$1 WHERE id=$2', [status, slotId]);
        return shape(await one(ctx, 'SELECT * FROM g3_cover_slots WHERE id=$1', [slotId]));
      },

      /** Breaks where I am the one covering, now or soon. */
      async mine(p) {
        need(ctx, p, 'live.board.view');
        const now = ctx.clock.now();
        const list = await rows(
          ctx,
          "SELECT * FROM g3_cover_slots WHERE (cover_by=$1 OR invigilator=$1) AND status<>'cancelled' AND ends_at>$2 ORDER BY starts_at",
          [p.userRef, new Date(now).toISOString()],
        );
        return {
          items: list.map((s) => ({
            ...shape(s),
            role: s.cover_by === p.userRef ? 'covering' : 'on_break',
            startsInMinutes: Math.max(0, minutesOf(ms(s.starts_at) - now)),
          })),
        };
      },
    };
  },
);
