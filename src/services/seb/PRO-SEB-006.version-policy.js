import { defineService } from '../../kernel/define.js';
import { cmpVersion } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-SEB-006', key: 'sebVersionPolicy', name: 'Version Policy', status: 'built' },
  () => ({
    /** Checks a detected SEB version/OS against the exam's frozen policy. */
    check(detected, settings) {
      const l = settings.lockdown;
      if (!detected.claimsSeb) return { ok: false, reason: 'seb_not_detected' };
      if (cmpVersion(detected.version, l.minSebVersion) < 0) return { ok: false, reason: 'seb_version_too_old', detail: `SEB ${detected.version} < required ${l.minSebVersion}` };
      if ((l.blockedSebVersions || []).some((v) => cmpVersion(detected.version, v) === 0)) return { ok: false, reason: 'seb_version_blocked', detail: `SEB ${detected.version} is blocked` };
      if (!l.allowedOs.includes(detected.os)) return { ok: false, reason: 'os_not_supported', detail: `OS "${detected.os}" not in ${l.allowedOs.join(', ')}` };
      return { ok: true, reason: 'version_ok' };
    },
  }),
);
