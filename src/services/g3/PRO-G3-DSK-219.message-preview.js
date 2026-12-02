import { defineService } from '../../kernel/define.js';
import {
  need,
  oneScoped,
  rows,
  one,
  assertCalm,
  text,
  badRequest,
  notFound,
  minutesOf,
  ms,
  MINUTE,
} from './_g3.js';

const WINDOW_MS = 5 * MINUTE;
const LIMIT = 4;

export default defineService(
  {
    code: 'PRO-G3-DSK-219',
    key: 'g3DskMessagePreview',
    name: 'Message Preview Before Sending',
    status: 'ui_untested',
    limitations:
      "Shows exactly the words the candidate will see, how many messages they have had recently and whether the wording is acceptable. Sending still goes through the standard messaging service. Templates are in English; the candidate's language is reported but not translated.",
  },
  (ctx) => ({
    async templates(p) {
      need(ctx, p, 'live.board.view');
      const list = ctx.svc.b8InvMessaging.templates();
      return {
        items: list.map((t) => ({ key: t.key, text: t.text, severity: t.severity || 'info' })),
      };
    },

    /** The final text, the checks it passes or fails, and what the candidate will be asked to do. Nothing is sent. */
    async preview(p, sessionId, { templateKey, addition = null } = {}) {
      need(ctx, p, 'session.message', 'session.message.assigned');
      const s = await oneScoped(ctx, p, sessionId);
      const tpl = ctx.svc.b8InvMessaging.templates().find((t) => t.key === templateKey);
      if (!tpl) throw notFound('No such message');
      const extra = text(addition, 'addition', { required: false, max: 200 });
      const problems = [];
      try {
        if (extra) assertCalm(extra, 'Your addition');
      } catch (e) {
        problems.push(e.message);
      }
      const final = extra ? `${tpl.text} ${extra}` : tpl.text;
      const since = new Date(ctx.clock.now() - WINDOW_MS).toISOString();
      const recent = await rows(
        ctx,
        'SELECT created_at FROM warnings WHERE session_id=$1 AND created_at>=$2 ORDER BY created_at',
        [sessionId, since],
      );
      if (recent.length >= LIMIT)
        problems.push(
          `This candidate has had ${recent.length} messages in five minutes. Use a supervisor or the pause flow instead.`,
        );
      const unseen = await one(
        ctx,
        'SELECT COUNT(*) AS n FROM warnings WHERE session_id=$1 AND acknowledged_at IS NULL',
        [sessionId],
      );
      const prefs = await one(
        ctx,
        'SELECT lang, large_print FROM g2_cand_prefs WHERE student_ref=$1',
        [s.student_ref],
      );
      const nextAllowedAt =
        recent.length >= LIMIT
          ? new Date(ms(recent[0].created_at) + WINDOW_MS).toISOString()
          : null;
      return {
        sessionId,
        studentRef: s.student_ref,
        templateKey: tpl.key,
        text: final,
        length: final.length,
        candidateSees: {
          where: 'On the exam screen, above the questions.',
          mustAcknowledge: true,
          language: prefs?.lang || 'en',
          largePrint: !!Number(prefs?.large_print || 0),
        },
        recent: {
          count: recent.length,
          limit: LIMIT,
          windowMinutes: minutesOf(WINDOW_MS),
          nextAllowedAt,
        },
        unacknowledged: Number(unseen?.n || 0),
        ok: problems.length === 0,
        problems,
      };
    },

    async send(p, sessionId, body = {}) {
      const pre = await this.preview(p, sessionId, body);
      if (!pre.ok) throw badRequest(pre.problems[0], { fields: ['addition'] }, 'preview_failed');
      const sent = await ctx.svc.b8InvMessaging.send(p, sessionId, {
        templateKey: body.templateKey,
        addition: body.addition || null,
      });
      return { ...sent, text: pre.text };
    },
  }),
);
