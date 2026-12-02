import { defineService } from '../../kernel/define.js';
import { conflict } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { latest } from '../../kernel/attest.js';
import { mediaFor } from '../live/_media.js';

export default defineService(
  { code: 'PRO-2CAM-001', key: 'secondaryCamera', name: 'Secondary Camera Support', status: 'built' },
  (ctx) => ({
    /** One answer to "is the second camera in a good state?", independent of the primary webcam. */
    async status(session) {
      const s = pj(session.policy_snapshot).secondaryCamera;
      if (s.mode === 'off') return { enabled: false, ready: true, role: 'off' };
      const dev = (await ctx.db.query("SELECT id, kind, label FROM proctoring_devices WHERE session_id=$1 AND role='secondary_camera' AND status='active' ORDER BY bound_at DESC LIMIT 1", [session.id])).rows[0];
      const cap = dev ? await latest(ctx, session.id, 'companion_capability', dev.id) : null;
      const stream = await ctx.svc.streams.get(session.id, 'secondary_cam');
      const owner = dev ? !!(await latest(ctx, session.id, 'device_ownership', dev.id)) : false;
      const placement = dev ? (await ctx.svc.placementPreview.status(session.id)).complete : false;
      const blockers = [];
      if (!dev) blockers.push('not_paired');
      if (dev && dev.kind === 'phone' && cap && cap.payload.ready === false) blockers.push('device_not_ready');
      if (dev && s.requireOwnershipConfirmation && !owner) blockers.push('ownership_unconfirmed');
      if (dev && s.requirePlacementPreview && !placement) blockers.push('placement_unconfirmed');
      if (dev && stream && stream.state === 'lost') blockers.push('feed_lost');
      const required = s.mode === 'required';
      return { enabled: true, required, role: required ? 'mandatory' : 'optional', device: dev ? { id: dev.id, kind: dev.kind, label: dev.label } : null, streamState: stream?.state ?? null, ownershipConfirmed: owner, placementConfirmed: placement, blockers, ready: blockers.length === 0 || !required && !dev };
    },
    /** Publisher side of the second camera's live feed (phone companion or the primary browser for a USB camera). */
    open: (session, device) => mediaFor(ctx).publisherOpen(session, device, 'secondary_cam'),
    poll: (session, device) => mediaFor(ctx).publisherPoll(session, device, 'secondary_cam'),
    answer: (session, device, msg) => mediaFor(ctx).publisherSend(session, device, 'secondary_cam', msg),
    async assertReady(session) {
      const st = await this.status(session);
      if (st.enabled && st.required && !st.ready) throw conflict(`The second camera is not ready: ${st.blockers.join(', ')}`, 'secondary_not_ready', st);
      return st;
    },
  }),
);
