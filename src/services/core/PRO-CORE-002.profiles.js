import { defineService } from '../../kernel/define.js';
import { clone } from '../../kernel/util.js';

/** Privacy-safe baseline (PRO-SEC-025): nothing optional is collected unless a profile or policy turns it on. */
export const BASE_SETTINGS = {
  lockdown: { mode: 'none', allowedOs: ['windows', 'macos'], minSebVersion: '3.5.0', blockedSebVersions: [],
    urlAllowlist: [], navigation: { newWindows: 'block', backForward: 'block', addressBar: 'block', reload: 'allow' },
    clipboard: 'block', printing: 'block', downloads: 'block', uploads: 'block', transferTypes: ['pdf', 'txt', 'png', 'jpg', 'docx'], transferMaxBytes: 5242880,
    prohibitedApps: ['teamviewer', 'anydesk', 'rustdesk', 'parsecd', 'obs', 'obs64', 'streamlabs', 'discord', 'skype', 'zoom', 'ms-teams', 'slack', 'telegram', 'whatsapp', 'tightvnc', 'vncviewer', 'logmein', 'splashtop'],
    screenCapture: 'block', virtualMachines: 'block' },
  webcam: { mode: 'off', snapshotIntervalSec: 0, liveView: false, requirePreview: false },
  secondaryCamera: { mode: 'off', placementGuide: '', approvedArea: '', requireOwnershipConfirmation: false, requirePlacementPreview: false, restrictedToExams: [], view: 'desk' },
  microphone: { mode: 'off', liveMonitoring: false },
  screen: { mode: 'off', recording: false, maxDisplays: 1, requiredSurface: 'monitor', requireShareGrant: false },
  liveInvigilation: { enabled: false },
  identity: { methods: ['roster'], stepUp: false, liveCheck: false },
  integrity: { heartbeatSec: 15, heartbeatLossSec: 60, allowDeviceReplacement: true, maxDeviceReplacements: 1, maxNetworkChangesBeforeWarn: 4, focusLossGraceSec: 3 },
  session: { pauseAllowed: true, maxPauses: 2, maxPauseMinutes: 10, abandonAfterMin: 20, lateEntryMin: 15, preflightFreshnessMin: 30 },
  evidence: { retentionDays: { snapshot: 30, recording: 60, audio: 60, screen: 60, identity_image: 30, log_export: 365, note: 365 } },
  ai: { acceptClientIndicators: false, minConfidence: 0.6 },
  privacy: { noticeVersion: '2026.1', lawfulBasis: 'legitimate_interest', justifications: {} },
  lowBandwidth: { allowed: true },
  consequences: { allowed: ['warning', 'refer_for_review'] },
  rules: { severityOverrides: {}, thresholds: [] },
};

export const PROFILES = {
  low_stakes_quiz: {
    session: { pauseAllowed: true, maxPauses: 3, abandonAfterMin: 30 },
  },
  continuous_assessment: {
    webcam: { mode: 'optional', snapshotIntervalSec: 0 },
    session: { maxPauses: 2 },
    integrity: { maxDeviceReplacements: 1 },
  },
  practical: {
    webcam: { mode: 'required', snapshotIntervalSec: 120, liveView: true },
    secondaryCamera: { mode: 'optional' },
    liveInvigilation: { enabled: true },
    identity: { methods: ['roster', 'photo_review'] },
    session: { maxPauses: 1, maxPauseMinutes: 10 },
  },
  high_stakes: {
    lockdown: { mode: 'seb' },
    webcam: { mode: 'required', snapshotIntervalSec: 60, liveView: true },
    microphone: { mode: 'required' },
    screen: { mode: 'required' },
    liveInvigilation: { enabled: true },
    identity: { methods: ['roster', 'photo_review', 'live_review'], stepUp: true, liveCheck: true },
    integrity: { allowDeviceReplacement: false, maxDeviceReplacements: 0, heartbeatLossSec: 45, maxNetworkChangesBeforeWarn: 3 },
    session: { pauseAllowed: true, maxPauses: 1, maxPauseMinutes: 5, abandonAfterMin: 10, lateEntryMin: 10 },
    ai: { acceptClientIndicators: true },
  },
};

export default defineService(
  { code: 'PRO-CORE-002', key: 'profiles', name: 'Examination Security Profiles', status: 'built' },
  () => ({
    names: () => Object.keys(PROFILES),
    base: () => clone(BASE_SETTINGS),
    /** Settings contributed by a named profile (partial object, merged by the inheritance engine). */
    forProfile(name) {
      if (!PROFILES[name]) throw new Error(`unknown security profile "${name}"`);
      return clone(PROFILES[name]);
    },
  }),
);
