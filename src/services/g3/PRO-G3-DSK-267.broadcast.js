import { defineService } from '../../kernel/define.js';
import {
  need,
  rows,
  put,
  insert,
  nowIso,
  text,
  loadExam,
  badRequest,
  conflict,
  tooMany,
  assertCalm,
  audit,
  scopedSessions,
  MINUTE,
} from './_g3.js';

const MAX_PER_HOUR = 6;
export const BROADCAST_TEMPLATES = [
  {
    key: 'time_reminder',
    subject: 'Time reminder',
    body: 'A reminder from the desk: please keep an eye on the clock on your exam screen. It is the one that counts.',
  },
  {
    key: 'platform_slow',
    subject: 'We know about a slow platform',
    body: 'We know the platform is running slowly for some of you. Your answers are saving. Please stay in the exam and do not refresh the page.',
  },
  {
    key: 'extra_time_platform',
    subject: 'Extra time because of the problem',
    body: 'Because of the problem just now, the exam officer will look at time for everyone affected. You do not need to do anything.',
  },
  {
    key: 'quiet_please',
    subject: 'Please keep the room quiet',
    body: 'Please keep your room quiet and keep the camera view as it was at the start. Thank you.',
  },
];

export default defineService(
  {
    code: 'PRO-G3-DSK-267',
    key: 'g3SupBroadcast',
    name: 'Message to Every Candidate in an Exam',
    status: 'ui_untested',
    limitations:
      'Reaches each live candidate as a staff message in their own inbox and an in-app notification. There is no push: a candidate sees it when their exam page next checks for messages (every few seconds). A candidate who has not started yet is not messaged.',
  },
  (ctx) => ({
    templates: () => BROADCAST_TEMPLATES,

    async preview(p, examId, { subject, body } = {}) {
      need(ctx, p, 'oversight.view');
      await loadExam(ctx, p, examId);
      const s = text(subject, 'subject', { min: 3, max: 80 });
      const b = text(body, 'body', { min: 10, max: 600 });
      const problems = [];
      for (const [label, v] of [
        ['The subject', s],
        ['The message', b],
      ]) {
        try {
          assertCalm(v, label);
        } catch (e) {
          problems.push(e.message);
        }
      }
      const sessions = await scopedSessions(ctx, p, {
        examId,
        states: ['admitted', 'active', 'paused', 'disconnected', 'locked'],
      });
      const since = new Date(ctx.clock.now() - 60 * MINUTE).toISOString();
      const recent = await rows(ctx, 'SELECT id FROM g3_broadcasts WHERE exam_id=$1 AND at>=$2', [
        examId,
        since,
      ]);
      if (recent.length >= MAX_PER_HOUR)
        problems.push(
          `${recent.length} broadcasts went out in the last hour. Too many messages disturb the exam.`,
        );
      return {
        examId,
        subject: s,
        message: b,
        recipients: sessions.length,
        sentThisHour: recent.length,
        limitPerHour: MAX_PER_HOUR,
        ok: problems.length === 0 && sessions.length > 0,
        problems: sessions.length
          ? problems
          : ['Nobody is sitting this exam right now.', ...problems],
      };
    },

    async send(p, examId, { subject, body, expected } = {}) {
      need(ctx, p, 'oversight.view');
      const pre = await this.preview(p, examId, { subject, body });
      if (!pre.ok) throw badRequest(pre.problems[0], null, 'broadcast_refused');
      if (Number(expected) !== pre.recipients)
        throw conflict(
          `The number of candidates changed to ${pre.recipients}. Look again.`,
          'list_changed',
        );
      const recent = pre.sentThisHour;
      if (recent >= MAX_PER_HOUR) throw tooMany('Too many broadcasts this hour', 600);
      const sessions = await scopedSessions(ctx, p, {
        examId,
        states: ['admitted', 'active', 'paused', 'disconnected', 'locked'],
      });
      const id = await put(ctx, 'g3_broadcasts', {
        exam_id: examId,
        actor: p.userRef,
        subject: pre.subject,
        body: pre.message,
        recipients: sessions.length,
        delivered: 0,
        at: nowIso(ctx),
      });
      let delivered = 0;
      const failed = [];
      for (const s of sessions) {
        try {
          const t = await ctx.svc.g2CanThreads.message(p, s.id, {
            subject: pre.subject,
            body: pre.message,
          });
          await insert(ctx, 'g3_broadcast_deliveries', {
            broadcast_id: id,
            session_id: s.id,
            thread_id: t.id,
          });
          delivered += 1;
        } catch (e) {
          failed.push({ sessionId: s.id, studentRef: s.student_ref, reason: e.message });
        }
      }
      await ctx.db.query('UPDATE g3_broadcasts SET delivered=$1 WHERE id=$2', [delivered, id]);
      await audit(ctx, p, 'desk.broadcast', 'exam', examId, {
        id,
        recipients: sessions.length,
        delivered,
      });
      return { id, recipients: sessions.length, delivered, failed };
    },

    /** Past broadcasts for an exam, with how many candidates have read theirs. */
    async history(p, examId) {
      need(ctx, p, 'oversight.view', 'live.board.view');
      await loadExam(ctx, p, examId);
      const list = await rows(
        ctx,
        'SELECT * FROM g3_broadcasts WHERE exam_id=$1 ORDER BY at DESC LIMIT 30',
        [examId],
      );
      const items = [];
      for (const b of list) {
        const read = await rows(
          ctx,
          'SELECT COUNT(*) AS n FROM g3_broadcast_deliveries d JOIN g2_thread_messages m ON m.thread_id=d.thread_id WHERE d.broadcast_id=$1 AND m.read_at IS NOT NULL',
          [b.id],
        );
        items.push({
          id: b.id,
          by: b.actor,
          subject: b.subject,
          body: b.body,
          recipients: b.recipients,
          delivered: b.delivered,
          read: Number(read[0].n),
          at: b.at,
        });
      }
      return { items };
    },
  }),
);
