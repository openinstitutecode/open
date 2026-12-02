import { defineService } from '../../kernel/define.js';
import { getPath } from '../../kernel/util.js';
import { validateLockdown } from '../seb/_lockdown.js';

const MODES = ['off', 'optional', 'required'];

export default defineService(
  { code: 'PRO-CORE-004', key: 'featureToggles', name: 'Per-Exam Feature Selection', status: 'built' },
  (ctx) => ({
    /**
     * Validates the independent switches (webcam, microphone, screen, secondary camera, lockdown, live
     * invigilation) and the dependencies between them. Returns [{severity, path, message}].
     *
     * partial=true validates a policy FRAGMENT (only keys present, enum/range checks) because dependencies can
     * be satisfied by another level or the exam profile. The fully resolved policy is always validated
     * strictly when a session is created (PRO-CORE-009), where errors block entry (fail closed).
     * Strict mode also runs PRO-SEC-012 (data minimisation) and PRO-2CAM-018 (secondary-camera privacy boundaries).
     */
    validate(settings, { partial = false } = {}) {
      const out = [];
      const add = (severity, path, message) => out.push({ severity, path, message });
      const v = (p) => getPath(settings, p);
      const has = (p) => v(p) !== undefined;

      for (const p of ['webcam.mode', 'secondaryCamera.mode', 'microphone.mode', 'screen.mode']) {
        if ((!partial || has(p)) && !MODES.includes(v(p))) add('error', p, `${p} must be one of ${MODES.join('/')}`);
      }
      if ((!partial || has('lockdown.mode')) && !['none', 'seb'].includes(v('lockdown.mode'))) add('error', 'lockdown.mode', 'lockdown.mode must be "none" or "seb"');
      const interval = v('webcam.snapshotIntervalSec');
      if (interval !== undefined && (typeof interval !== 'number' || (interval !== 0 && interval < 10))) {
        add('error', 'webcam.snapshotIntervalSec', 'Snapshot interval must be 0 (off) or at least 10 s; shorter is disproportionate');
      }
      validateLockdown(settings, add);
      ctx.svc.biometricControls.validate(settings, add);
      if (partial) return out;

      if (v('secondaryCamera.mode') !== 'off' && v('webcam.mode') === 'off') add('error', 'secondaryCamera.mode', 'A secondary camera requires the primary webcam to be enabled');
      if (v('microphone.liveMonitoring') && v('microphone.mode') === 'off') add('error', 'microphone.liveMonitoring', 'Live audio monitoring requires the microphone to be enabled');
      if (v('screen.recording') && v('screen.mode') === 'off') add('error', 'screen.recording', 'Screen recording requires screen capture to be enabled');
      if (v('webcam.liveView') && v('webcam.mode') === 'off') add('error', 'webcam.liveView', 'Live webcam view requires the webcam to be enabled');
      if (v('webcam.liveView') && !v('liveInvigilation.enabled')) add('warning', 'webcam.liveView', 'Live view is enabled but live invigilation is off; nobody will watch the feed');
      if (v('identity.liveCheck') && !v('liveInvigilation.enabled')) add('error', 'identity.liveCheck', 'A live identity check needs live invigilation');
      if (v('integrity.heartbeatLossSec') < 3 * v('integrity.heartbeatSec')) add('error', 'integrity.heartbeatLossSec', 'heartbeatLossSec must be at least 3× heartbeatSec');

      for (const p of ctx.svc.dataMinimization.check(settings)) out.push(p);      // PRO-SEC-012
      for (const p of ctx.svc.privacyBoundaries.check(settings)) out.push(p);     // PRO-2CAM-018
      for (const p of ctx.svc.cameraRoles.validate(settings)) out.push(p);        // PRO-2CAM-014
      return out;
    },
  }),
);
