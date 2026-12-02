import { defineService } from '../../kernel/define.js';
import { conflict } from '../../kernel/errors.js';
import { mediaFor } from '../live/_media.js';

const KIND = 'screen';

export default defineService(
  { code: 'PRO-SCR-002', key: 'liveScreen', name: 'Live Screen Sharing', status: 'blackbox',
    limitations: 'Same signalling core as PRO-CAM-003 with screen-specific rules, tested with synthetic SDP: the screen policy must be on, the candidate must have recorded the separate screen-share grant when the policy requires one, and the shared surface must have been approved (PRO-SCR-010). The getDisplayMedia capture and WebRTC transport (public/media-publisher.js) have NOT been run in a real browser; SEB does not expose getDisplayMedia on every platform, so a screen feed from inside SEB is unverified.' },
  (ctx) => ({
    async open(session, device) {
      await ctx.svc.screenConsent.assertGranted(session);
      return mediaFor(ctx).publisherOpen(session, device, KIND);
    },
    poll: (session, device) => mediaFor(ctx).publisherPoll(session, device, KIND),
    answer: (session, device, msg) => mediaFor(ctx).publisherSend(session, device, KIND, msg),
    /** Viewing needs an approved surface (PRO-SCR-010) so a feed of the wrong surface is never shown as "the exam screen". */
    join: (principal, session, purpose) => mediaFor(ctx).viewerJoin(principal, session, KIND, { purpose, extra: async () => {
      const bad = (await ctx.db.query("SELECT id FROM proctoring_events WHERE session_id=$1 AND type='screen_surface_not_approved' LIMIT 1", [session.id])).rows[0];
      if (bad) throw conflict('The shared surface was not approved; ask the candidate to share the required surface', 'surface_not_approved');
    } }),
  }),
);
