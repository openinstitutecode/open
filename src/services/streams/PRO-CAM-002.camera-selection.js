import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { attest, latest } from '../../kernel/attest.js';

export const VIRTUAL = /(obs|virtual|manycam|xsplit|snap camera|ndi|vcam|splitcam|youcam|mmhmm|streamlabs|cam ?link|unity video)/i;
export const PHONE = /(droidcam|epoccam|iriun|camo|continuity)/i;

export default defineService(
  { code: 'PRO-CAM-002', key: 'cameraSelection', name: 'Camera Selection', status: 'blackbox',
    limitations: 'BATCH 3: the browser-side code that completes this feature (public/proctor-probe.js, public/proctor-client.js) is now written but has NOT been run in any real browser, camera, phone or throttled network, so the whole feature is untested end to end. Earlier note: Validates the chosen camera against the list the client says is available, flags device names typical of virtual-camera software and records every change. Device names are reported by the browser and can be renamed or spoofed, so a name match is a reason for human review, not proof; no match is not proof of a real camera.' },
  (ctx) => ({
    async select(session, { selected, available }) {
      if (!selected?.deviceId || !selected?.label) throw badRequest('selected.deviceId and selected.label required');
      if (!Array.isArray(available) || !available.length || available.length > 20) throw badRequest('available must list 1-20 cameras');
      for (const c of [selected, ...available]) if (typeof c.deviceId !== 'string' || typeof c.label !== 'string' || c.label.length > 120 || c.deviceId.length > 200) throw badRequest('camera entries need deviceId and label (label up to 120 chars)');
      if (!available.some((c) => c.deviceId === selected.deviceId)) throw badRequest('The selected camera is not in the available list', null, 'camera_not_available');
      const prev = await latest(ctx, session.id, 'camera_selection');
      const virtual = VIRTUAL.test(selected.label);
      const phone = PHONE.test(selected.label);
      const changed = !!prev && prev.payload.deviceId !== selected.deviceId;
      await attest(ctx, session.id, 'camera_selection', session.student_ref, { deviceId: selected.deviceId, label: selected.label, virtual, phone, changed });
      if (virtual) await ctx.record(session.id, { type: 'virtual_camera_suspected', source: 'server:camera-selection', payload: { label: selected.label, changed } });
      return { accepted: !virtual, virtualSuspected: virtual, phoneCameraSuspected: phone, changed, advice: virtual ? 'This looks like virtual-camera software. Choose a physical camera or ask an invigilator.' : null };
    },
  }),
);
