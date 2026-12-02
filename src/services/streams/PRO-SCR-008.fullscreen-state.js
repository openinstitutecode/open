import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-SCR-008', key: 'fullscreenState', name: 'Full-Screen State Events', status: 'built' },
  (ctx) => ({
    /** Total time out of full screen and the number of exits. Informational only: leaving full screen has many innocent causes (notification, OS dialog, browser bug). */
    async summary(sessionId) {
      const ev = await ctx.svc.tamperLog.list(sessionId, { limit: 5000, types: ['fullscreen_exit', 'fullscreen_enter', 'session_submitted'] });
      let out = null, total = 0, longest = 0, exits = 0;
      for (const e of ev) {
        if (e.type === 'fullscreen_exit' && out === null) { out = e.occurredAt; exits++; }
        else if (out !== null && (e.type === 'fullscreen_enter' || e.type === 'session_submitted')) { const d = e.occurredAt - out; total += d; longest = Math.max(longest, d); out = null; }
      }
      const ongoing = out !== null ? ctx.clock.now() - out : 0;
      return { exits, totalOutMs: total + ongoing, longestOutMs: Math.max(longest, ongoing), currentlyOut: out !== null, interpretation: 'informational; not evidence of misconduct' };
    },
  }),
);
