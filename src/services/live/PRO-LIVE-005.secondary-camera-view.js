import { defineService } from '../../kernel/define.js';
import { conflict } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { mediaFor } from './_media.js';

export default defineService(
  { code: 'PRO-LIVE-005', key: 'secondaryView', name: 'Secondary Camera View', status: 'blackbox',
    limitations: 'Server logic tested with synthetic SDP: the view opens only when the policy enables a secondary camera, a paired device is active, and (where the policy demands it) the candidate confirmed ownership of that device (PRO-2CAM-006). Display and WebRTC subscription (public/invigilator-wall.js) have NOT been run on a real phone or browser.' },
  (ctx) => ({
    async open(principal, session, purpose) {
      return mediaFor(ctx).viewerJoin(principal, session, 'secondary_cam', { purpose, extra: async () => {
        if (!(await ctx.svc.pairing.hasActiveSecondary(session.id))) throw conflict('No secondary camera is currently paired', 'no_secondary_device');
        if (pj(session.policy_snapshot).secondaryCamera.requireOwnershipConfirmation && !(await ctx.svc.deviceOwnership.confirmedFor(session.id))) throw conflict('The candidate has not confirmed this device yet', 'ownership_unconfirmed');
      } });
    },
    /** What the viewer should show when there is nothing to show, so a missing feed is never mistaken for an empty desk. */
    async availability(session) {
      const st = await ctx.svc.streams.get(session.id, 'secondary_cam');
      const room = await mediaFor(ctx).room(session.id, 'secondary_cam');
      return { enabled: pj(session.policy_snapshot).secondaryCamera.mode !== 'off', paired: await ctx.svc.pairing.hasActiveSecondary(session.id), streamState: st?.state ?? null, feed: room?.state ?? 'not_started' };
    },
  }),
);
