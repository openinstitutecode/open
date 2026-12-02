import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-CAM-009', key: 'cameraDisconnect', name: 'Camera Disconnection Alerts', status: 'built' },
  (ctx) => ({
    /** Detects the PRIMARY camera stopping (no growing frame counter beyond the policy loss window). Recovery is recorded by streams.report. */
    sweep: () => ctx.svc.streams.sweepKinds(['primary_cam']),
  }),
);
