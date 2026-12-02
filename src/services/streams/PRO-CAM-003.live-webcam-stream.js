import { defineService } from '../../kernel/define.js';
import { mediaFor } from '../live/_media.js';

const KIND = 'primary_cam';

export default defineService(
  { code: 'PRO-CAM-003', key: 'liveWebcam', name: 'Live Webcam Stream', status: 'blackbox',
    limitations: 'Signalling, authorisation, viewer limits, audit and policy gating are implemented and tested with synthetic SDP: candidate publishes through an HTTP mailbox, an authorised invigilator joins with a 2-minute scoped credential, access ends the moment an assignment ends. The WebRTC transport itself (public/media-publisher.js, public/invigilator-wall.js) has NOT been run in a real browser or across real NATs/TURN; no frame has ever been streamed by this code. A TURN server is needed for candidates behind strict firewalls.' },
  (ctx) => ({
    /** Candidate side: announce the primary webcam as a live feed. Refused unless the policy enables live view (webcam.liveView + live invigilation). */
    open: (session, device) => mediaFor(ctx).publisherOpen(session, device, KIND),
    poll: (session, device) => mediaFor(ctx).publisherPoll(session, device, KIND),
    answer: (session, device, msg) => mediaFor(ctx).publisherSend(session, device, KIND, msg),
    /** Staff side: assigned invigilators, supervisors and officers. A purpose is mandatory and recorded. */
    join: (principal, session, purpose) => mediaFor(ctx).viewerJoin(principal, session, KIND, { purpose }),
    viewers: async (sessionId) => { const r = await mediaFor(ctx).room(sessionId, KIND); return r ? mediaFor(ctx).viewers(r.id) : []; },
  }),
);
