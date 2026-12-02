import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-SCR-012', key: 'captureHealth', name: 'Evidence Capture Health', status: 'built' },
  (ctx) => ({
    /**
     * Distinguishes "sharing was requested" from "frames are actually arriving": health is derived from the last
     * time a growing frame counter or evidence bytes reached the server, never from a client-set flag.
     */
    async forSession(sessionId) {
      const streams = await ctx.svc.streams.forSession(sessionId);
      const now = ctx.clock.now();
      return streams.map((s) => {
        const age = s.lastFrameAt ? now - s.lastFrameAt : null;
        const health = s.state === 'expected' ? 'never_started' : s.state === 'lost' ? 'lost' : age !== null && age > 30000 ? 'stalling' : 'receiving';
        return { kind: s.kind, health, lastFrameAgoMs: age, bytesTotal: s.bytesTotal };
      });
    },
  }),
);
