import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-ACC-009', key: 'streamPrioritization', name: 'Audio and Video Prioritization', status: 'blackbox',
    limitations: 'BATCH 3: the browser-side code that completes this feature (public/proctor-probe.js, public/proctor-client.js) is now written but has NOT been run in any real browser, camera, phone or throttled network, so the whole feature is untested end to end. Earlier note: Computes which monitored channels to keep and which to suspend for a given resource budget, from the frozen policy (required channels are never suspended). Applying the plan (stopping a track, lowering a bitrate) is done by the client.' },
  () => ({
    /** Priority order: answer autosave and heartbeat are not streams and are never shed; then required channels by evidential value; optional channels last. */
    plan(session, budgetKbps) {
      const s = pj(session.policy_snapshot);
      const items = [
        { channel: 'webcam', mode: s.webcam.mode, kbps: s.webcam.liveView ? 400 : 20, value: 5 },
        { channel: 'screen', mode: s.screen.mode, kbps: s.screen.recording ? 800 : 200, value: 4 },
        { channel: 'microphone', mode: s.microphone.mode, kbps: s.microphone.liveMonitoring ? 48 : 16, value: 3 },
        { channel: 'secondary_camera', mode: s.secondaryCamera.mode, kbps: 300, value: 2 },
      ].filter((i) => i.mode !== 'off');
      const required = items.filter((i) => i.mode === 'required'), optional = items.filter((i) => i.mode === 'optional').sort((a, b) => b.value - a.value);
      let used = required.reduce((a, i) => a + i.kbps, 0);
      const keep = required.map((i) => i.channel), suspend = [];
      for (const i of optional) { if (used + i.kbps <= budgetKbps) { used += i.kbps; keep.push(i.channel); } else suspend.push(i.channel); }
      return { keep, suspend, requiredKbps: required.reduce((a, i) => a + i.kbps, 0), plannedKbps: used, budgetKbps, budgetInsufficientForRequired: required.reduce((a, i) => a + i.kbps, 0) > budgetKbps };
    },
  }),
);
