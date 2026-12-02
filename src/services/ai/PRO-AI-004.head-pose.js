import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { median, intake, recent } from './_detector.js';

const CAL_N = 10, N = 8, YAW = 25, PITCH = 20, MIN_SPAN_MS = 6000, MAX_SPAN_MS = 30000;
const ang = (v) => Number.isFinite(v) && Math.abs(v) <= 180;

export default defineService(
  { code: 'PRO-AI-004', key: 'headPose', name: 'Head Pose Indicators', status: 'blackbox',
    limitations: 'The sustained-deviation logic is real and tested: a per-session baseline from the first 10 estimates, then 8 consecutive estimates beyond 25 degrees yaw or 20 degrees pitch spread over 6-30 s become one indicator that never interprets gaze. The estimator that produces yaw/pitch is NOT included as a trained model: public/face-detector.js derives a crude yaw/pitch proxy from FaceDetector landmarks (eye and nose positions), has not been run on a camera, and has no accuracy evaluation. Head turns are normal behaviour (thinking, reading, glare), so the indicator is review-priority only.' },
  (ctx) => ({
    async report(session, { yaw, pitch, roll = 0, confidence, modelRef }) {
      if (![yaw, pitch, roll].every(ang)) throw badRequest('yaw, pitch and roll must be degrees within -180..180');
      const r = await intake(ctx, session, 'head_pose', { modelRef, confidence, value: { yaw, pitch, roll } });
      if (!r.accepted) return r;
      const all = await recent(ctx, session.id, 'head_pose', { limit: CAL_N + N + 2 });
      if (all.length <= CAL_N) return { accepted: true, calibrating: true, collected: all.length };
      const cal = all.slice(0, CAL_N); const base = { yaw: median(cal.map((c) => c.yaw)), pitch: median(cal.map((c) => c.pitch)) };
      const win = all.slice(-N);
      const dev = win.map((w) => ({ dyaw: Math.abs(w.yaw - base.yaw), dpitch: Math.abs(w.pitch - base.pitch) }));
      const span = win[win.length - 1].at - win[0].at;
      const sustained = win.length === N && dev.every((d) => d.dyaw > YAW || d.dpitch > PITCH) && span >= MIN_SPAN_MS && span <= MAX_SPAN_MS;
      let flagged = false;
      if (sustained && r.meetsThreshold) {
        flagged = true;
        await ctx.record(session.id, { type: 'head_pose_sustained', source: 'model:' + r.modelRef.name, confidence, modelRef: r.modelRef, payload: { baseline: base, maxYawDeviation: Math.max(...dev.map((d) => d.dyaw)), maxPitchDeviation: Math.max(...dev.map((d) => d.dpitch)), spanMs: span, note: 'orientation only; gaze direction is not interpreted' }, clientKey: `ai4:${Math.floor(ctx.clock.now() / 60000)}` });
      }
      return { accepted: true, calibrating: false, flagged, baseline: base };
    },
  }),
);
