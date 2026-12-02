import { defineService } from '../../kernel/define.js';
import { clamp, pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-CAM-011', key: 'sampling', name: 'Configurable Sampling', status: 'built' },
  (ctx) => ({
    /**
     * What the client should do next, computed server-side from the frozen policy and the client's measured uplink:
     * snapshot interval, metrics report interval and detector frame rate. Poor bandwidth lengthens intervals (never below the
     * policy minimums for required evidence, and never turns on a collection channel the policy did not enable).
     */
    plan(session, { uplinkKbps } = {}) {
      const s = pj(session.policy_snapshot);
      const forced = s.lowBandwidth.forced === true;
      const poor = forced || (Number.isFinite(uplinkKbps) && uplinkKbps < 300);
      const base = s.webcam.snapshotIntervalSec;
      const intervalSec = base === 0 ? 0 : poor && s.lowBandwidth.allowed ? clamp(base * 2, base, 300) : base;
      return {
        snapshotIntervalSec: intervalSec,
        metricsIntervalSec: poor ? 10 : 5,
        detectorFps: poor ? 1 : 2,
        heartbeatSec: s.integrity.heartbeatSec,
        lowBandwidth: poor && s.lowBandwidth.allowed,
        video: s.webcam.mode !== 'off' ? ctx.svc.adaptiveQuality.choose(session, { uplinkKbps }) : null,
        channels: { webcam: s.webcam.mode !== 'off', secondaryCamera: s.secondaryCamera.mode !== 'off', microphone: s.microphone.mode !== 'off', screen: s.screen.mode !== 'off' },
      };
    },
  }),
);
