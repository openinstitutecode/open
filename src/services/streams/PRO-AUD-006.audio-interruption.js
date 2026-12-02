import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-AUD-006', key: 'audioInterruption', name: 'Audio Interruption Alerts', status: 'built' },
  (ctx) => ({
    /** Microphone loss/muting is detected when its stream stops reporting; recovery is recorded when it resumes. */
    sweep: () => ctx.svc.streams.sweepKinds(['mic']),
  }),
);
