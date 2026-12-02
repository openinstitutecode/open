import { defineService } from '../../kernel/define.js';
import { need, rows, one, nowIso, ms, text, oneOfList, insert, audit, HOUR, badRequest, notFound } from './_g6.js';
import { uuid } from '../../kernel/util.js';

/**
 * How fast a case must be decided. Vendors sell this as tiers (a few hours for urgent exams, a day or more for the rest), because
 * a candidate who has been flagged on a licensing exam cannot wait three days for a decision. Until now a case had only the deadlines the
 * candidate sees (explanation and appeal), and nothing said how long the institution gives itself to decide.
 *
 * The tier belongs to the exam. A case is waiting while it has no finding and is not closed, and its due time is when it was opened plus the
 * tier's hours. The board reports what is overdue, what is about to be, and how often decisions were on time over the last 30 days.
 */
export const TIERS = {
  urgent: { hours: 3, name: 'Urgent', blurb: 'Decided within 3 hours. For exams where a result is needed the same day, such as a licensing sitting.' },
  priority: { hours: 12, name: 'Priority', blurb: 'Decided within 12 hours. Within the working day after the exam.' },
  standard: { hours: 72, name: 'Standard', blurb: 'Decided within 3 days. The default.' },
};
export const DEFAULT_TIER = 'standard';
const WAITING = `i.finding IS NULL AND i.status <> 'closed'`;

export default defineService(
  {
    code: 'PRO-G6-REV-001',
    key: 'g6ReviewTurnaround',
    name: 'Review Turnaround Tiers',
    status: 'ui_untested',
    limitations:
      'A decision is counted as on time using the tier the exam has now, not the tier it had when the case was decided, and the time of the decision is the last update of the case. Tested through the API and a real browser against seeded data; not judged against a real caseload.',
  },
  (ctx) => {
    const tierOf = (row) => (TIERS[row?.tier] ? row.tier : DEFAULT_TIER);
    const dueOf = (createdAt, tier) => ms(createdAt) + TIERS[tier].hours * HOUR;

    async function exams(p) {
      const list = await rows(ctx, 'SELECT e.exam_id, e.title, t.tier, t.set_by, t.set_at, t.reason FROM portal_exams e LEFT JOIN g6_review_tiers t ON t.exam_id = e.exam_id WHERE e.institution_id = $1', [p.inst]);
      return new Map(list.map((r) => [r.exam_id, r]));
    }

    return {
      tiers() {
        return Object.entries(TIERS).map(([id, t]) => ({ id, ...t }));
      },

      /** The board: every exam with its tier, what is waiting for a decision, and how often decisions were on time. */
      async board(p, { examId = null } = {}) {
        need(ctx, p, 'turnaround.view');
        const now = ctx.clock.now();
        const byExam = await exams(p);
        if (examId && !byExam.has(examId)) throw notFound('No such exam');
        const waiting = await rows(
          ctx,
          `SELECT i.id, i.case_no, i.classification, i.status, i.assignee, i.created_at, s.exam_id FROM proctoring_incidents i JOIN proctoring_sessions s ON s.id = i.session_id WHERE i.institution_id = $1 AND ${WAITING} ORDER BY i.created_at`,
          [p.inst],
        );
        const decided = await rows(
          ctx,
          `SELECT i.created_at, i.updated_at, s.exam_id FROM proctoring_incidents i JOIN proctoring_sessions s ON s.id = i.session_id WHERE i.institution_id = $1 AND i.finding IS NOT NULL AND i.updated_at >= $2`,
          [p.inst, new Date(now - 30 * 24 * HOUR).toISOString()],
        );
        const cases = waiting
          .filter((c) => !examId || c.exam_id === examId)
          .map((c) => {
            const tier = tierOf(byExam.get(c.exam_id));
            const dueAt = dueOf(c.created_at, tier);
            const minutesLeft = Math.round((dueAt - now) / 60000);
            const window = TIERS[tier].hours * 60;
            const state = minutesLeft < 0 ? 'overdue' : minutesLeft <= Math.max(60, window * 0.25) ? 'due_soon' : 'on_track';
            return { id: c.id, caseNo: c.case_no, examId: c.exam_id, classification: c.classification, status: c.status, assignee: c.assignee || null, createdAt: c.created_at, dueAt: new Date(dueAt).toISOString(), minutesLeft, state, tier };
          })
          .sort((a, b) => a.minutesLeft - b.minutesLeft);
        const summary = [];
        for (const [id, e] of byExam) {
          if (examId && id !== examId) continue;
          const tier = tierOf(e);
          const mine = cases.filter((c) => c.examId === id);
          const done = decided.filter((d) => d.exam_id === id);
          const onTime = done.filter((d) => ms(d.updated_at) <= dueOf(d.created_at, tier)).length;
          if (!mine.length && !done.length && !e.tier) continue; // quiet exams with no tier set are left out of the summary
          summary.push({
            examId: id,
            title: e.title,
            tier,
            tierIsDefault: !e.tier,
            hours: TIERS[tier].hours,
            waiting: mine.length,
            overdue: mine.filter((c) => c.state === 'overdue').length,
            dueSoon: mine.filter((c) => c.state === 'due_soon').length,
            oldestWaitingMinutes: mine.length ? Math.round((now - Math.min(...mine.map((c) => ms(c.createdAt)))) / 60000) : 0,
            decided30d: done.length,
            onTimePercent: done.length ? Math.round((100 * onTime) / done.length) : null,
          });
        }
        return {
          generatedAt: nowIso(ctx),
          tiers: this.tiers(),
          exams: summary,
          cases,
          totals: { waiting: cases.length, overdue: cases.filter((c) => c.state === 'overdue').length, dueSoon: cases.filter((c) => c.state === 'due_soon').length },
        };
      },

      /** Choose how fast cases of one exam must be decided. The reason is kept, and every change is in the history and the audit log. */
      async setTier(p, examId, body) {
        need(ctx, p, 'turnaround.manage');
        const tier = oneOfList(body?.tier, Object.keys(TIERS), 'tier');
        const reason = text(body?.reason, 'reason', { min: 10, max: 300 });
        const exam = await one(ctx, 'SELECT exam_id, title FROM portal_exams WHERE exam_id=$1 AND institution_id=$2', [examId, p.inst]);
        if (!exam) throw notFound('No such exam');
        const before = await one(ctx, 'SELECT tier FROM g6_review_tiers WHERE exam_id=$1', [examId]);
        const at = nowIso(ctx);
        if (before) await ctx.db.query('UPDATE g6_review_tiers SET tier=$1, set_by=$2, reason=$3, set_at=$4 WHERE exam_id=$5', [tier, p.userRef, reason, at, examId]);
        else await insert(ctx, 'g6_review_tiers', { exam_id: examId, tier, set_by: p.userRef, reason, set_at: at });
        await insert(ctx, 'g6_review_tier_history', { id: uuid(), exam_id: examId, tier, set_by: p.userRef, reason, set_at: at });
        await audit(ctx, p, 'turnaround.tier_set', 'exam', examId, { from: before?.tier || DEFAULT_TIER, to: tier });
        return { examId, tier, hours: TIERS[tier].hours, previous: before?.tier || null, setAt: at };
      },

      async history(p, examId) {
        need(ctx, p, 'turnaround.view');
        const exam = await one(ctx, 'SELECT exam_id FROM portal_exams WHERE exam_id=$1 AND institution_id=$2', [examId, p.inst]);
        if (!exam) throw notFound('No such exam');
        return { history: (await rows(ctx, 'SELECT tier, set_by, reason, set_at FROM g6_review_tier_history WHERE exam_id=$1 ORDER BY set_at DESC', [examId])).map((r) => ({ tier: r.tier, hours: TIERS[r.tier]?.hours ?? null, setBy: r.set_by, reason: r.reason, setAt: r.set_at })) };
      },
    };
  },
);
