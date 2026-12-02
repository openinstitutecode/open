import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-SCR-006', key: 'screenInterruption', name: 'Screen Stream Interruption', status: 'built' },
  (ctx) => ({
    /** Screen-capture suspension or permission loss shows up as the screen stream no longer delivering frames. */
    sweep: () => ctx.svc.streams.sweepKinds(['screen']),
  }),
);
