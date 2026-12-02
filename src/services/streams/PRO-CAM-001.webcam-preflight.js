import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { attest } from '../../kernel/attest.js';

export default defineService(
  { code: 'PRO-CAM-001', key: 'webcamPreflight', name: 'Webcam Preflight', status: 'blackbox',
    limitations: 'BATCH 3: the browser-side code that completes this feature (public/proctor-probe.js, public/proctor-client.js) is now written but has NOT been run in any real browser, camera, phone or throttled network, so the whole feature is untested end to end. Earlier note: Evaluates measurements the candidate\'s browser reports (permission, resolution, frame rate, brightness, frames received) against fixed minimums and the policy\'s webcam mode. The measurements are self-reported and no browser client exists in this batch, so the probe itself has not run on real cameras. A failed check is advice to the candidate; it is not an accusation.' },
  (ctx) => ({
    evaluate(settings, r) {
      const required = settings.webcam.mode === 'required';
      const issues = [];
      const add = (code, advice, blocking = required) => issues.push({ code, advice, blocking });
      if (r.permission !== 'granted') add('permission_not_granted', 'Allow camera access in the browser prompt or site settings, then run the check again.');
      else {
        if (!(r.framesReceived >= 5)) add('no_frames', 'No video frames arrived. Close other apps that use the camera and reconnect it.');
        if (!(r.width >= 640 && r.height >= 360)) add('resolution_low', 'The camera resolution is below 640x360. Choose a better camera or lighting.');
        if (!(r.fps >= 10)) add('fps_low', 'The camera is delivering fewer than 10 frames per second. Close other programs and try again.');
        if (r.luma !== undefined && r.luma < 25) add('too_dark', 'The image is very dark. Turn on a light in front of you.', false);
        if (r.lumaStdDev !== undefined && r.lumaStdDev < 4) add('flat_image', 'The image looks blank or covered. Uncover the lens.');
      }
      return { applicable: settings.webcam.mode !== 'off', ready: !issues.some((i) => i.blocking), issues };
    },
    async check(session, r) {
      if (!r || typeof r !== 'object') throw badRequest('report required');
      if (!['granted', 'denied', 'prompt'].includes(r.permission)) throw badRequest('permission must be granted, denied or prompt');
      for (const k of ['width', 'height', 'fps', 'framesReceived', 'luma', 'lumaStdDev']) if (r[k] !== undefined && !Number.isFinite(r[k])) throw badRequest(`${k} must be a number`);
      const res = this.evaluate(pj(session.policy_snapshot), r);
      await attest(ctx, session.id, 'webcam_preflight', session.student_ref, { ...res, report: { permission: r.permission, width: r.width, height: r.height, fps: r.fps } });
      return res;
    },
  }),
);
