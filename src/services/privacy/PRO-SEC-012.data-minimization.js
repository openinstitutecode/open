import { defineService } from '../../kernel/define.js';
import { getPath } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-SEC-012', key: 'dataMinimization', name: 'Data Minimisation', status: 'built' },
  () => ({
    /**
     * Every collection channel that is switched on needs a written justification (≥15 chars) in the policy. Exams cannot start from a
     * policy that collects without one. Returns [{severity, path, message}]. Also used by featureToggles.validate (strict mode).
     */
    check(settings) {
      const out = [];
      const v = (p) => getPath(settings, p);
      const just = v('privacy.justifications') || {};
      const need = (channel, on) => {
        if (on && !(typeof just[channel] === 'string' && just[channel].trim().length >= 15)) {
          out.push({ severity: 'error', path: `privacy.justifications.${channel}`, message: `Collecting ${channel} needs a written justification of at least 15 characters (data minimisation)` });
        }
      };
      need('webcam', v('webcam.mode') !== 'off' && (v('webcam.snapshotIntervalSec') > 0 || v('webcam.liveView')));
      need('secondaryCamera', v('secondaryCamera.mode') !== 'off');
      need('microphone', v('microphone.mode') !== 'off');
      need('screen', v('screen.mode') !== 'off');
      return out;
    },
    /** What this policy collects, in plain terms (used by the PIA and the notice review). */
    inventory(settings) {
      const v = (p) => getPath(settings, p);
      return [
        v('webcam.mode') !== 'off' && { channel: 'webcam', stills: v('webcam.snapshotIntervalSec') > 0, live: !!v('webcam.liveView') },
        v('secondaryCamera.mode') !== 'off' && { channel: 'secondary_camera' },
        v('microphone.mode') !== 'off' && { channel: 'microphone', live: !!v('microphone.liveMonitoring') },
        v('screen.mode') !== 'off' && { channel: 'screen', recording: !!v('screen.recording') },
      ].filter(Boolean);
    },
  }),
);
