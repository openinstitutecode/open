import { defineService } from '../../kernel/define.js';
import { notFound, notify, rows, one, count, nowIso, ms } from './_g2.js';

export default defineService(
  {
    code: 'PRO-G2-CAN-164',
    key: 'g2CanNotifications',
    name: 'Notification Centre',
    status: 'ui_untested',
    limitations:
      'In-app only. The contact preferences decide which reminders are created here; sending an email or SMS for them is not done by this service. Reminders for exams and deadlines are created when the candidate opens the list, not by a scheduler.',
  },
  (ctx) => {
    const shape = (n) => ({
      id: n.id,
      kind: n.kind,
      title: n.title,
      body: n.body,
      link: n.link,
      at: n.created_at,
      read: !!n.read_at,
    });
    /** Creates the reminders that are due now. Safe to call often: each has a fixed key. */
    async function sync(p) {
      const prefs = await ctx.svc.g2CanPrefs.get(p);
      const now = ctx.clock.now();
      if (prefs.notifyDeadlines) {
        const up = await rows(
          ctx,
          `SELECT s.id, x.title, x.opens_at FROM proctoring_sessions s JOIN portal_exams x ON x.exam_id=s.exam_id WHERE s.student_ref=$1 AND s.institution_id=$2 AND s.state IN ('waiting','admitted')`,
          [p.studentRef, p.inst],
        );
        for (const r of up) {
          const d = ms(r.opens_at) - now;
          if (d > 0 && d < 24 * 3600000)
            await notify(ctx, p.studentRef, {
              kind: 'exam',
              title: `${r.title} opens soon`,
              body: 'Finish getting ready now so you are not rushed.',
              link: `#/candidate/session/${r.id}/prepare`,
              dedupe: `upcoming:${r.id}`,
            });
        }
        const due = await rows(
          ctx,
          `SELECT i.id, i.explanation_due_at, i.case_no FROM proctoring_incidents i JOIN proctoring_sessions s ON s.id=i.session_id WHERE s.student_ref=$1 AND s.institution_id=$2 AND i.status='awaiting_candidate'`,
          [p.studentRef, p.inst],
        );
        for (const i of due) {
          const d = ms(i.explanation_due_at) - now;
          if (d > 0 && d < 48 * 3600000)
            await notify(ctx, p.studentRef, {
              kind: 'deadline',
              title: `Time to explain is running out (${i.case_no})`,
              body: 'You can still add your explanation.',
              link: `#/candidate/incident/${i.id}`,
              dedupe: `explain:${i.id}:${i.explanation_due_at}`,
            });
        }
      }
    }
    return {
      async list(p, { unreadOnly = false, limit = 50 } = {}) {
        await sync(p);
        const lim = Math.min(Math.max(Number(limit) || 50, 1), 200);
        const list = await rows(
          ctx,
          `SELECT * FROM g2_notifications WHERE student_ref=$1 ${unreadOnly ? 'AND read_at IS NULL' : ''} ORDER BY created_at DESC LIMIT ${lim}`,
          [p.studentRef],
        );
        return { items: list.map(shape), unread: await this.unread(p) };
      },
      async unread(p) {
        return count(
          ctx,
          'SELECT COUNT(*) AS n FROM g2_notifications WHERE student_ref=$1 AND read_at IS NULL',
          [p.studentRef],
        );
      },
      async markRead(p, id) {
        const n = await one(ctx, 'SELECT id FROM g2_notifications WHERE id=$1 AND student_ref=$2', [
          id,
          p.studentRef,
        ]);
        if (!n) throw notFound('No such notification');
        await ctx.db.query(
          'UPDATE g2_notifications SET read_at=$1 WHERE id=$2 AND read_at IS NULL',
          [nowIso(ctx), id],
        );
        return { id, read: true };
      },
      async markAll(p) {
        const r = await ctx.db.query(
          'UPDATE g2_notifications SET read_at=$1 WHERE student_ref=$2 AND read_at IS NULL',
          [nowIso(ctx), p.studentRef],
        );
        return { marked: r.rowCount };
      },
      sync,
    };
  },
);
