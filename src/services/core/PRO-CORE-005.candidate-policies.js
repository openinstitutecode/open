import { defineService } from '../../kernel/define.js';
import { clone, getPath, setPath } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-CORE-005', key: 'candidatePolicies', name: 'Candidate-Specific Policies', status: 'built' },
  () => ({
    /**
     * Overlay approved accommodations on a resolved policy. Every change is listed in `adjustments`
     * (stored in the session snapshot). Relaxing a control that carries assessment risk adds a compensating control
     * instead of silently weakening the examination.
     */
    apply(settings, accommodations) {
      const s = clone(settings);
      const adjustments = [];
      let extraMinutes = 0;
      const note = (accId, kind, change) => adjustments.push({ accommodationId: accId, kind, change });
      const set = (accId, kind, path, value) => {
        const before = getPath(s, path);
        if (JSON.stringify(before) !== JSON.stringify(value)) { setPath(s, path, value); note(accId, kind, `${path}: ${JSON.stringify(before)} → ${JSON.stringify(value)}`); }
      };
      for (const a of accommodations) {
        const p = a.params;
        switch (a.kind) {
          case 'extra_time': extraMinutes += p.extraMinutes; note(a.id, a.kind, `+${p.extraMinutes} min`); break;
          case 'pause_allowance':
            set(a.id, a.kind, 'session.maxPauses', s.session.maxPauses + p.extraPauses);
            if (p.extraMinutes) set(a.id, a.kind, 'session.maxPauseMinutes', s.session.maxPauseMinutes + p.extraMinutes);
            break;
          case 'audio_exempt': {
            const wasOn = s.microphone.mode !== 'off';
            set(a.id, a.kind, 'microphone.mode', 'off'); set(a.id, a.kind, 'microphone.liveMonitoring', false);
            if (wasOn) set(a.id, a.kind, 'liveInvigilation.enabled', true); // compensating control
            break;
          }
          case 'camera_alternative_id':
            set(a.id, a.kind, 'identity.methods', ['roster', 'manual_fallback']); set(a.id, a.kind, 'identity.liveCheck', false); set(a.id, a.kind, 'identity.alternative', true);
            set(a.id, a.kind, 'liveInvigilation.enabled', true);
            break;
          case 'assistive_tech': set(a.id, a.kind, 'lockdown.assistiveAllowances', [...new Set([...(s.lockdown.assistiveAllowances || []), ...p.software])]); break;
          case 'vm_exception': set(a.id, a.kind, 'lockdown.vmException', true); set(a.id, a.kind, 'liveInvigilation.enabled', true); break;
          case 'low_bandwidth_forced': set(a.id, a.kind, 'lowBandwidth.forced', true); break;
          case 'alternative_route':
            set(a.id, a.kind, 'session.alternativeRoute', true);
            for (const [path, v] of [['webcam.mode', 'off'], ['webcam.liveView', false], ['webcam.snapshotIntervalSec', 0], ['secondaryCamera.mode', 'off'], ['microphone.mode', 'off'], ['microphone.liveMonitoring', false], ['screen.mode', 'off'], ['screen.recording', false], ['identity.methods', ['roster', 'manual_fallback']], ['identity.liveCheck', false]]) set(a.id, a.kind, path, v);
            break;
          case 'language': set(a.id, a.kind, 'privacy.locale', p.locale); break;
          default: note(a.id, a.kind, 'ignored: unknown kind');
        }
      }
      return { settings: s, adjustments, extraMinutes };
    },
  }),
);
