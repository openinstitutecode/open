import { defineService } from '../../kernel/define.js';
import { getPath } from '../../kernel/util.js';
import { BASE_SETTINGS } from '../core/PRO-CORE-002.profiles.js';

const SAFE = [
  ['secondaryCamera.mode', 'off'], ['microphone.mode', 'off'], ['screen.mode', 'off'], ['webcam.mode', 'off'],
  ['webcam.snapshotIntervalSec', 0], ['webcam.liveView', false], ['screen.recording', false], ['microphone.liveMonitoring', false], ['ai.acceptClientIndicators', false],
];

export default defineService(
  { code: 'PRO-SEC-025', key: 'privacyDefaults', name: 'Privacy-Safe Defaults', status: 'built' },
  () => ({
    /** The baseline every policy is built on collects nothing optional; this verifies it and reports what a given policy turned ON relative to it. */
    baselineIsSafe() { return SAFE.every(([p, want]) => getPath(BASE_SETTINGS, p) === want); },
    enabledBeyondBaseline(settings) {
      return SAFE.filter(([p, want]) => getPath(settings, p) !== want).map(([p]) => ({ path: p, value: getPath(settings, p), justification: p.split('.')[0] }));
    },
  }),
);
