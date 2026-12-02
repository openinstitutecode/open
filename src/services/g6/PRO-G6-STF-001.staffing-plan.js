import { defineService } from '../../kernel/define.js';
import { need, rows, one, nowIso, text, int, insert, audit, DAY, badRequest, conflict, notFound } from './_g6.js';
import { uuid } from '../../kernel/util.js';

/**
 * Staffing before an exam, not just during it. Invigilators were only ever recorded against live sessions, so nobody could answer "will
 * we have enough people on Thursday?" until candidates were already writing. A person who runs an exam wants to see, for every exam
 * opening soon: how many candidates are enrolled, how many invigilators are rostered, and how many more are needed at the ratio they chose.
 *
 * The ratio is per exam (candidates for each invigilator). It defaults to 25, a figure commonly used for remote proctoring, and can be set from 5 to 100.
 * When three or more invigilators are needed one spare is recommended, because a single absence otherwise puts the whole exam under ratio.
 */
export const DEFAULT_RATIO = 25;
export const MIN_RATIO = 5;
export const MAX_RATIO = 100;

export default defineService(
  {
    code: 'PRO-G6-STF-001',
    key: 'g6StaffingPlan',
    name: 'Invigilator Staffing Plan',
    status: 'ui_untested',
    limitations:
      'Expected candidates are the enrolled people on the exam roster; people who will not turn up are not predicted. A rostered invigilator is a name, not a calendar: shifts and breaks inside the exam window are not planned. Tested through the API and a real browser against seeded data.',
  },
  (ctx) => {
    const neededFor = (expected, ratio) => {
      if (!expected) return 0;
      const base = Math.ceil(expected / ratio);
      return base >= 3 ? base + 1 : base;
    };

    async function planFor(p, exam, now) {
      const target = await one(ctx, 'SELECT candidates_per_invigilator AS r, set_by, set_at FROM g6_staffing_targets WHERE exam_id=$1', [exam.exam_id]);
      const ratio = Number(target?.r || DEFAULT_RATIO);
      const expected = Number((await one(ctx, "SELECT COUNT(*) AS n FROM portal_roster WHERE exam_id=$1 AND enrolment_status='enrolled'", [exam.exam_id])).n);
      const staff = await rows(ctx, 'SELECT person_ref, added_by, added_at FROM g6_exam_staff WHERE exam_id=$1 AND removed_at IS NULL ORDER BY added_at', [exam.exam_id]);
      const live = await rows(ctx, 'SELECT invigilator, COUNT(*) AS sessions FROM invigilator_assignments WHERE exam_id=$1 AND ended_at IS NULL GROUP BY invigilator', [exam.exam_id]);
      const names = new Set([...staff.map((s) => s.person_ref), ...live.map((l) => l.invigilator)]);
      const onHand = names.size;
      const needed = neededFor(expected, ratio);
      const shortfall = Math.max(0, needed - onHand);
      const state = !expected ? 'no_candidates' : onHand === 0 ? 'no_staff' : shortfall > 0 ? 'short' : 'covered';
      const load = live.map((l) => ({ person: l.invigilator, sessions: Number(l.sessions), overloaded: Number(l.sessions) > Math.ceil(ratio * 1.25) })).sort((a, b) => b.sessions - a.sessions);
      return {
        examId: exam.exam_id,
        title: exam.title,
        opensAt: exam.opens_at,
        closesAt: exam.closes_at,
        status: exam.status,
        opensInMinutes: Math.round((Date.parse(exam.opens_at) - now) / 60000),
        expected,
        ratio,
        ratioIsDefault: !target,
        needed,
        spareRecommended: Math.ceil(expected / ratio) >= 3 && expected > 0,
        rostered: staff.map((s) => ({ person: s.person_ref, addedBy: s.added_by, addedAt: s.added_at })),
        assignedLive: load,
        onHand,
        shortfall,
        actualRatio: onHand ? Math.round((expected / onHand) * 10) / 10 : null,
        state,
      };
    }

    return {
      limits() {
        return { defaultRatio: DEFAULT_RATIO, min: MIN_RATIO, max: MAX_RATIO };
      },

      /** Every exam open now or opening within `days`, with who is rostered and what is still needed. */
      async plan(p, { days = 7 } = {}) {
        need(ctx, p, 'staffing.view');
        const span = int(days, 'days', { min: 1, max: 60 });
        const now = ctx.clock.now();
        const list = await rows(
          ctx,
          `SELECT exam_id, title, opens_at, closes_at, status FROM portal_exams WHERE institution_id=$1 AND status IN ('scheduled','open') AND closes_at >= $2 AND opens_at <= $3 ORDER BY opens_at`,
          [p.inst, new Date(now).toISOString(), new Date(now + span * DAY).toISOString()],
        );
        const exams = [];
        for (const e of list) exams.push(await planFor(p, e, now));
        return {
          generatedAt: nowIso(ctx),
          days: span,
          limits: this.limits(),
          exams,
          totals: { exams: exams.length, short: exams.filter((e) => e.state === 'short' || e.state === 'no_staff').length, missingInvigilators: exams.reduce((n, e) => n + e.shortfall, 0) },
        };
      },

      async setTarget(p, examId, body) {
        need(ctx, p, 'staffing.manage');
        const ratio = int(body?.candidatesPerInvigilator, 'candidatesPerInvigilator', { min: MIN_RATIO, max: MAX_RATIO });
        const exam = await one(ctx, 'SELECT exam_id FROM portal_exams WHERE exam_id=$1 AND institution_id=$2', [examId, p.inst]);
        if (!exam) throw notFound('No such exam');
        const before = await one(ctx, 'SELECT candidates_per_invigilator AS r FROM g6_staffing_targets WHERE exam_id=$1', [examId]);
        const at = nowIso(ctx);
        if (before) await ctx.db.query('UPDATE g6_staffing_targets SET candidates_per_invigilator=$1, set_by=$2, set_at=$3 WHERE exam_id=$4', [ratio, p.userRef, at, examId]);
        else await insert(ctx, 'g6_staffing_targets', { exam_id: examId, candidates_per_invigilator: ratio, set_by: p.userRef, set_at: at });
        await audit(ctx, p, 'staffing.ratio_set', 'exam', examId, { from: before ? Number(before.r) : DEFAULT_RATIO, to: ratio });
        return { examId, candidatesPerInvigilator: ratio };
      },

      async addStaff(p, examId, body) {
        need(ctx, p, 'staffing.manage');
        const person = text(body?.person, 'person', { min: 3, max: 80 });
        const exam = await one(ctx, "SELECT exam_id, status FROM portal_exams WHERE exam_id=$1 AND institution_id=$2", [examId, p.inst]);
        if (!exam) throw notFound('No such exam');
        if (['closed', 'cancelled'].includes(exam.status)) throw badRequest('This exam is over, so it cannot be staffed', {}, 'exam_over');
        const dup = await one(ctx, 'SELECT id FROM g6_exam_staff WHERE exam_id=$1 AND person_ref=$2 AND removed_at IS NULL', [examId, person]);
        if (dup) throw conflict(`${person} is already rostered for this exam`, 'already_rostered');
        const id = uuid();
        await insert(ctx, 'g6_exam_staff', { id, exam_id: examId, person_ref: person, added_by: p.userRef, added_at: nowIso(ctx), removed_at: null });
        await audit(ctx, p, 'staffing.added', 'exam', examId, { person });
        return { id, examId, person };
      },

      async removeStaff(p, examId, person) {
        need(ctx, p, 'staffing.manage');
        const row = await one(ctx, 'SELECT id FROM g6_exam_staff WHERE exam_id=$1 AND person_ref=$2 AND removed_at IS NULL', [examId, person]);
        if (!row) throw notFound(`${person} is not rostered for this exam`);
        await ctx.db.query('UPDATE g6_exam_staff SET removed_at=$1 WHERE id=$2', [nowIso(ctx), row.id]);
        await audit(ctx, p, 'staffing.removed', 'exam', examId, { person });
        return { examId, person, removed: true };
      },
    };
  },
);
