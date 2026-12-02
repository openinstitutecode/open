import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { attest, all } from '../../kernel/attest.js';
import { VIRTUAL } from './PRO-CAM-002.camera-selection.js';

const MAX_ATTEMPTS = 5, WINDOW_MS = 10 * 60 * 1000;

export default defineService(
  { code: 'PRO-CAM-015', key: 'previewRecovery', name: 'Camera Preview Recovery', status: 'built' },
  (ctx) => ({
    /**
     * After a technical interruption the candidate asks to restore the preview. Preference order: the same camera; otherwise the first PERMITTED one
     * (not virtual-camera software). The chosen camera goes through the normal selection checks (PRO-CAM-002) and, if the live stream is currently lost,
     * the existing recovery step (PRO-SES-009) so the interruption is closed once frames flow again.
     */
    async recover(session, { permission, available, previousDeviceId = null }) {
      if (pj(session.policy_snapshot).webcam.mode === 'off') return { applicable: false };
      if (!['granted', 'denied', 'prompt'].includes(permission)) throw badRequest('permission must be granted, denied or prompt');
      if (!Array.isArray(available) || available.length > 20) throw badRequest('available must be a list of up to 20 cameras');
      const attempts = (await all(ctx, session.id, 'preview_recovery')).filter((a) => ctx.clock.now() - a.at < WINDOW_MS).length;
      if (attempts >= MAX_ATTEMPTS) throw conflict('Too many recovery attempts; ask an invigilator for help', 'recovery_limit');
      const note = async (outcome, extra = {}) => { await attest(ctx, session.id, 'preview_recovery', session.student_ref, { outcome, ...extra }); };
      if (permission !== 'granted') { await note('permission_missing'); return { restored: false, action: 'grant_permission', advice: 'Allow camera access in the browser prompt or the site settings, then try again.' }; }
      const permitted = available.filter((c) => typeof c?.deviceId === 'string' && typeof c?.label === 'string' && !VIRTUAL.test(c.label));
      if (!permitted.length) { await note('no_permitted_camera'); return { restored: false, action: 'ask_invigilator', advice: 'No permitted camera was found. Plug in a physical camera or ask an invigilator.' }; }
      const same = permitted.find((c) => c.deviceId === previousDeviceId);
      const chosen = same || permitted[0];
      const sel = await ctx.svc.cameraSelection.select(session, { selected: chosen, available });
      let streamRecovery = null;
      const st = await ctx.svc.streams.get(session.id, 'primary_cam');
      if (st?.state === 'lost') streamRecovery = await ctx.svc.cameraRecovery.restore(session, { kind: 'primary_cam', cameraLabel: chosen.label });
      await note(same ? 'same_device' : 'alternative_device', { deviceId: chosen.deviceId });
      return { restored: sel.accepted, device: { deviceId: chosen.deviceId, label: chosen.label }, how: same ? 'same_device' : 'alternative_device', changed: sel.changed, previewRequired: pj(session.policy_snapshot).webcam.requirePreview === true, streamRecovery };
    },
  }),
);
