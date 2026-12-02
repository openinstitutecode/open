import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows, ms, minutesOf } from './_g3.js';

export default defineService(
  {
    code: 'PRO-G3-DSK-220',
    key: 'g3DskMessageReceipts',
    name: 'Message History with Read Receipts',
    status: 'ui_untested',
    limitations:
      '"Seen" means the candidate\'s page reported it was shown or acknowledged. It does not prove the candidate read it. Merges standard messages and free-text threads.',
  },
  (ctx) => ({
    async history(p, sessionId) {
      need(ctx, p, 'live.board.view');
      await oneScoped(ctx, p, sessionId);
      const now = ctx.clock.now();
      const standard = await rows(
        ctx,
        'SELECT id, template_key, message, severity, sent_by, created_at, acknowledged_at FROM warnings WHERE session_id=$1 ORDER BY created_at',
        [sessionId],
      );
      const threads = await rows(
        ctx,
        'SELECT id, kind, subject, status FROM g2_threads WHERE session_id=$1',
        [sessionId],
      );
      const byThread = new Map(threads.map((t) => [t.id, t]));
      const msgs = threads.length
        ? await rows(
            ctx,
            `SELECT id, thread_id, author_role, author, body, at, read_at FROM g2_thread_messages WHERE thread_id IN (${threads.map((_, i) => `$${i + 1}`).join(',')}) ORDER BY at`,
            threads.map((t) => t.id),
          )
        : [];
      const items = [
        ...standard.map((w) => ({
          id: `w:${w.id}`,
          channel: 'standard',
          direction: 'to_candidate',
          by: w.sent_by,
          text: w.message,
          at: w.created_at,
          seenAt: w.acknowledged_at,
          status: w.acknowledged_at ? 'seen' : 'not_seen',
          waitingMinutes: w.acknowledged_at ? null : minutesOf(now - ms(w.created_at)),
        })),
        ...msgs.map((m) => {
          const t = byThread.get(m.thread_id);
          const toCandidate = m.author_role === 'staff';
          return {
            id: `m:${m.id}`,
            channel: 'thread',
            direction: toCandidate
              ? 'to_candidate'
              : m.author_role === 'candidate'
                ? 'from_candidate'
                : 'system',
            by: m.author,
            text: m.body,
            subject: t?.subject,
            threadId: m.thread_id,
            threadKind: t?.kind,
            at: m.at,
            seenAt: m.read_at,
            status: toCandidate ? (m.read_at ? 'seen' : 'not_seen') : 'n/a',
            waitingMinutes: toCandidate && !m.read_at ? minutesOf(now - ms(m.at)) : null,
          };
        }),
      ].sort((a, b) => ms(a.at) - ms(b.at));
      const toCand = items.filter((i) => i.direction === 'to_candidate');
      const unseen = toCand.filter((i) => i.status === 'not_seen');
      return {
        sessionId,
        items,
        summary: {
          sent: toCand.length,
          seen: toCand.length - unseen.length,
          notSeen: unseen.length,
          longestWaitMinutes: unseen.reduce((m, i) => Math.max(m, i.waitingMinutes || 0), 0),
          fromCandidate: items.filter((i) => i.direction === 'from_candidate').length,
        },
      };
    },
  }),
);
