import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

export const LADDER = [
  { level: 0, width: 1280, height: 720, fps: 15, kbps: 1200 },
  { level: 1, width: 960, height: 540, fps: 12, kbps: 700 },
  { level: 2, width: 640, height: 360, fps: 10, kbps: 350 },
  { level: 3, width: 480, height: 270, fps: 8, kbps: 180 },
];

export default defineService(
  { code: 'PRO-ACC-008', key: 'adaptiveQuality', name: 'Adaptive Video Quality', status: 'blackbox',
    limitations: 'BATCH 3: the browser-side code that completes this feature (public/proctor-probe.js, public/proctor-client.js) is now written but has NOT been run in any real browser, camera, phone or throttled network, so the whole feature is untested end to end. Earlier note: Chooses the capture profile the client should use from its measured uplink, with hysteresis (down at once, up only after two consecutive good reports) and policy floors. It returns settings only: there is no video pipeline or media gateway in this batch to apply or verify them. When even the lowest rung does not fit, the answer is snapshots-only if the policy allows low bandwidth, otherwise "cannot sustain" so a human can decide, never a silent drop.' },
  (ctx) => ({
    choose(session, { uplinkKbps }) {
      const s = pj(session.policy_snapshot);
      const st = (ctx._adaptiveQ ||= new Map());
      const cur = st.get(session.id) || { level: 0, good: 0 };
      const forced = !!s.lowBandwidth.forced;
      if (!Number.isFinite(uplinkKbps) || uplinkKbps < 0) return { profile: LADDER[forced ? 2 : cur.level], reason: 'uplink_unknown' };
      const floor = forced || !s.webcam.liveView ? 3 : 2; // live view needs at least 640x360
      const fit = LADDER.find((r) => r.kbps <= uplinkKbps * 0.6 && r.level >= (forced ? 2 : 0));
      if (!fit || fit.level > floor) {
        const mode = s.lowBandwidth.allowed ? 'snapshots_only' : 'cannot_sustain';
        st.set(session.id, { level: floor, good: 0 });
        return { profile: LADDER[floor], mode, reason: 'uplink_below_minimum' };
      }
      let level = cur.level;
      if (fit.level > cur.level) { level = fit.level; cur.good = 0; } // worse network: step down immediately
      else if (fit.level < cur.level) { cur.good++; if (cur.good >= 2) { level = cur.level - 1; cur.good = 0; } } // better network: step up one rung after two reports
      else cur.good = 0;
      st.set(session.id, { level, good: cur.good });
      return { profile: LADDER[level], mode: 'video', reason: level === cur.level ? 'unchanged' : 'adapted' };
    },
  }),
);
