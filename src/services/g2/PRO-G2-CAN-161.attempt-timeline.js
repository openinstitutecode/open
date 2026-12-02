import { defineService } from '../../kernel/define.js';
import { EVENTS } from '../../kernel/events.js';
import { candSession } from './_g2.js';

/** Event types that tell a candidate something they can follow. Integrity, automated and review events are never listed here. */
const t = (v) => (typeof v === 'number' ? v : Date.parse(v));
const SHOW = new Set(['informational', 'technical']);

export default defineService(
  {
    code: 'PRO-G2-CAN-161',
    key: 'g2CanTimeline',
    name: 'Attempt Timeline in Plain Words',
    status: 'ui_untested',
    limitations:
      'Lists only informational and technical events from the log, described with the registry wording. It leaves out anything an integrity officer or a reviewer recorded, so it is not a full account of the attempt.',
  },
  (ctx) => ({
    async timeline(p, sessionId) {
      await candSession(ctx, p, sessionId);
      const events = await ctx.svc.tamperLog.list(sessionId, { limit: 2000 });
      const items = [];
      for (const e of events) {
        const def = EVENTS[e.type];
        if (!def || !SHOW.has(def.category)) continue;
        if (def.severity === 'info' && ['heartbeat'].includes(e.type)) continue;
        items.push({
          at: e.occurredAt,
          what: def.desc,
          kind: def.category === 'technical' ? 'technical' : 'step',
        });
      }
      const collapsed = [];
      for (const it of items) {
        const last = collapsed[collapsed.length - 1];
        if (last && last.what === it.what && Math.abs(t(it.at) - t(last.at)) < 60000) {
          last.count += 1;
          continue;
        }
        collapsed.push({ ...it, count: 1 });
      }
      return {
        sessionId,
        items: collapsed,
        note: 'This is a plain list of what happened in your session. It is not a finding of any kind.',
      };
    },
  }),
);
