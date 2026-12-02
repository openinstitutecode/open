import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-2CAM-012', key: 'secondaryLoss', name: 'Secondary Camera Loss Alerts', status: 'built' },
  (ctx) => ({
    /** Secondary feed loss is tracked and alerted independently of the primary camera's status. */
    sweep: () => ctx.svc.streams.sweepKinds(['secondary_cam']),
  }),
);
