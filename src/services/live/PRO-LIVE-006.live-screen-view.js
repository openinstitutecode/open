import { defineService } from '../../kernel/define.js';
import { conflict } from '../../kernel/errors.js';
import { gate, mediaFor } from './_media.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-LIVE-006', key: 'screenView', name: 'Live Screen View', status: 'blackbox',
    limitations: 'Server logic tested with synthetic SDP: opens the screen feed and, when permitted, the primary camera alongside it as one audited bundle ("alongside camera feeds"). Layout and WebRTC subscription (public/invigilator-wall.js) have NOT been run in a browser.' },
  (ctx) => ({
    /** Joins the screen feed and, if the policy allows live view of the webcam and the candidate is publishing it, the camera too. */
    async open(principal, session, purpose) {
      const screen = await ctx.svc.liveScreen.join(principal, session, purpose);
      let camera = null; let cameraSkipped = null;
      if (!gate(pj(session.policy_snapshot), 'primary_cam').allowed) cameraSkipped = 'live_view_not_enabled';
      else {
        const room = await mediaFor(ctx).room(session.id, 'primary_cam');
        if (!room || room.state === 'closed') cameraSkipped = 'camera_feed_not_started';
        else camera = await ctx.svc.liveWebcam.join(principal, session, purpose);
      }
      return { screen, camera, cameraSkipped };
    },
  }),
);
