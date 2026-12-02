import { defineService } from '../../kernel/define.js';
import { candSession, rows, ms } from './_g2.js';

export default defineService(
  {
    code: 'PRO-G2-CAN-137',
    key: 'g2CanTracker',
    name: 'Everything I Asked For, in One List',
    status: 'ui_untested',
    limitations:
      'Pulls together support requests, pause and extension requests, breaks, questions and identity-help conversations. Each item keeps the status of its own system; no new status is invented here.',
  },
  (ctx) => ({
    async list(p, sessionId) {
      await candSession(ctx, p, sessionId);
      const items = [];
      for (const r of await ctx.svc.b8CanRequests.mine(p, sessionId))
        items.push({
          source: r.kind || 'request',
          id: r.id,
          title: r.title || r.kind || 'Request',
          status: r.status,
          at: r.at || r.createdAt || null,
          detail: r.detail || null,
        });
      const breaks = await rows(
        ctx,
        'SELECT id, reason, status, created_at, decision_note FROM g2_breaks WHERE session_id=$1',
        [sessionId],
      );
      for (const b of breaks)
        items.push({
          source: 'break',
          id: b.id,
          title: 'Break request',
          status: b.status,
          at: b.created_at,
          detail: b.decision_note || b.reason,
        });
      const threads = await rows(
        ctx,
        'SELECT id, kind, subject, status, updated_at FROM g2_threads WHERE session_id=$1',
        [sessionId],
      );
      for (const t of threads)
        items.push({
          source: `thread_${t.kind}`,
          id: t.id,
          title: t.subject,
          status: t.status,
          at: t.updated_at,
          detail: null,
        });
      const t = (v) => (v === null || v === undefined ? 0 : typeof v === 'number' ? v : ms(v));
      items.sort((a, b) => t(b.at) - t(a.at));
      const open = items.filter((i) =>
        ['requested', 'open', 'pending', 'approved', 'started', 'queued'].includes(
          String(i.status),
        ),
      ).length;
      return { items, open };
    },
  }),
);
