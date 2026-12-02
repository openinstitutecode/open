import { defineService } from '../../kernel/define.js';

/** Estimated sustained uplink needed by the monitoring channels a policy enables (kbps). */
export function minUplinkKbps(s) {
  let k = 64; // heartbeat + event telemetry
  if (s.webcam.mode !== 'off') k += s.webcam.liveView ? 600 : 60;
  if (s.secondaryCamera.mode !== 'off') k += s.webcam.liveView ? 600 : 60;
  if (s.microphone.mode !== 'off') k += s.microphone.liveMonitoring ? 48 : 16;
  if (s.screen.mode !== 'off') k += s.screen.recording ? 800 : 200;
  if (s.lowBandwidth.forced) k = Math.round(k * 0.4);
  return k;
}

export default defineService(
  { code: 'PRO-CORE-006', key: 'readiness', name: 'Proctoring Readiness Checklist', status: 'built' },
  () => ({
    /** Candidate-facing checklist derived from the frozen policy (what must be true before admission). */
    build(settings) {
      const items = [];
      const add = (id, kind, label, required, detail = {}) => items.push({ id, kind, label, required, ...detail });
      add('login', 'identity', 'Signed in with your MEASUR account', true);
      add('notice', 'ack', 'Read and accept the monitoring and privacy notice', true);
      if (settings.lockdown.mode === 'seb') {
        add('seb', 'software', `Safe Exam Browser ${settings.lockdown.minSebVersion} or newer, started from the exam link`, true, { minVersion: settings.lockdown.minSebVersion, os: settings.lockdown.allowedOs });
      }
      const cam = (mode, id, label) => mode !== 'off' && add(id, 'equipment', label, mode === 'required');
      cam(settings.webcam.mode, 'webcam', 'Working webcam with permission granted');
      cam(settings.secondaryCamera.mode, 'secondary_camera', 'Second camera (USB camera or phone) paired to your session');
      cam(settings.microphone.mode, 'microphone', 'Working microphone with permission granted');
      cam(settings.screen.mode, 'screen', 'Share your entire examination screen when asked');
      for (const m of settings.identity.methods) {
        if (m === 'photo_review') add('id_photo', 'identity', 'Student ID card ready to show to the camera', true);
        if (m === 'live_review') add('id_live', 'identity', 'Live identity check with an invigilator', true);
        if (m === 'manual_fallback') add('id_manual', 'identity', 'Supervised manual identity verification', true);
      }
      if (settings.identity.stepUp) add('stepup', 'identity', 'Additional verification code', true);
      add('network', 'network', `Stable connection of at least ${minUplinkKbps(settings)} kbps upload`, true, { minUplinkKbps: minUplinkKbps(settings) });
      add('power', 'equipment', 'Device plugged in to power; quiet, well-lit room', false);
      return items;
    },
  }),
);
