import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { attest } from '../../kernel/attest.js';

export default defineService(
  { code: 'PRO-2CAM-002', key: 'companionCapability', name: 'Device Capability Check', status: 'blackbox',
    limitations: 'BATCH 3: the browser-side code that completes this feature (public/proctor-probe.js, public/proctor-client.js) is now written but has NOT been run in any real browser, camera, phone or throttled network, so the whole feature is untested end to end. Earlier note: Evaluates a capability report sent by the paired second device (camera access, back camera, resolution, battery, orientation, browser) and gives plain advice. Self-reported by the phone; the phone page that produces the report does not exist in this batch.' },
  (ctx) => ({
    evaluate(r) {
      const issues = []; const add = (code, advice, blocking = true) => issues.push({ code, advice, blocking });
      if (r.secureContext !== true || r.getUserMedia !== true) add('camera_api_unavailable', 'Open the pairing link in the phone\'s normal browser over HTTPS.');
      if (!(r.videoInputs >= 1)) add('no_camera', 'No camera was found on this device.');
      if (!(r.width >= 1280 && r.height >= 720)) add('resolution_low', 'Use a phone that can record at least 1280x720.', false);
      if (typeof r.batteryPct === 'number' && r.batteryPct < 30 && r.charging !== true) add('battery_low', 'Plug the phone in: it must stay on for the whole exam.');
      if (r.orientation && r.orientation !== 'landscape') add('portrait', 'Rotate the phone to landscape so the desk is in view.', false);
      return { ready: !issues.some((i) => i.blocking), issues };
    },
    async check(session, deviceId, r) {
      if (!r || typeof r !== 'object') throw badRequest('report required');
      for (const k of ['videoInputs', 'width', 'height', 'batteryPct']) if (r[k] !== undefined && !Number.isFinite(r[k])) throw badRequest(`${k} must be a number`);
      const res = this.evaluate(r);
      await attest(ctx, session.id, 'companion_capability', session.student_ref, res, deviceId);
      return res;
    },
  }),
);
