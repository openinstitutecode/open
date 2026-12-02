import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-SCR-009', key: 'focusChanges', name: 'Focus Change Events', status: 'built' },
  (ctx) => ({
    /** Focus/visibility losses with durations. Grace period from policy (integrity.focusLossGraceSec) separates incidental blips from sustained absence. */
    async summary(sessionId) {
      const s = (await ctx.db.query('SELECT policy_snapshot FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      const grace = pj(s.policy_snapshot).integrity.focusLossGraceSec * 1000;
      const ev = await ctx.svc.tamperLog.list(sessionId, { limit: 5000, types: ['focus_lost', 'focus_regained', 'visibility_hidden', 'visibility_visible'] });
      const episodes = []; let open = null;
      for (const e of ev) {
        if (['focus_lost', 'visibility_hidden'].includes(e.type) && !open) open = { from: e.occurredAt, via: e.type };
        else if (['focus_regained', 'visibility_visible'].includes(e.type) && open) { episodes.push({ ...open, to: e.occurredAt, durationMs: e.occurredAt - open.from }); open = null; }
      }
      if (open) episodes.push({ ...open, to: null, durationMs: ctx.clock.now() - open.from, ongoing: true });
      const sustained = episodes.filter((x) => x.durationMs > grace);
      return { episodes: episodes.length, sustained: sustained.length, graceMs: grace, totalMs: episodes.reduce((a, x) => a + x.durationMs, 0), longestMs: Math.max(0, ...episodes.map((x) => x.durationMs)), detail: episodes.slice(-50), interpretation: 'informational; a human decides what it means' };
    },
  }),
);
