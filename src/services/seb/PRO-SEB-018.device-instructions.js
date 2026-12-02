import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { lockdownOf } from './_lockdown.js';
import { pj } from '../../kernel/util.js';

const OS = {
  windows: ['Install the latest Safe Exam Browser for Windows from the official SEB website (safeexambrowser.org).', 'Close every other application, including messaging, screen-sharing and recording tools.', 'Open the exam link from your portal; SEB should start in full screen.'],
  macos: ['Install the latest Safe Exam Browser for macOS from the official SEB website (safeexambrowser.org).', 'Close every other application and turn off AirPlay/screen mirroring.', 'Open the exam link from your portal; SEB should start in full screen.'],
  ios: ['Install Safe Exam Browser from the App Store.', 'Turn on Do Not Disturb and close other apps.', 'Open the exam link from your portal.'],
};

export default defineService(
  { code: 'PRO-SEB-018', key: 'deviceInstructions', name: 'Device-Specific Instructions', status: 'blackbox',
    limitations: 'Candidate instructions are generated per operating system from the policy (docs/SEB-GUIDE.md has the operator steps). The steps were NOT checked against current releases of SEB on each OS, and the Swahili text has not been reviewed by a Swahili-speaking examiner.', },
  () => ({
    forPolicy(settings, os) {
      if (!OS[os]) throw badRequest(`os must be one of ${Object.keys(OS).join(', ')}`);
      const l = lockdownOf({ policy_snapshot: settings });
      const s = pj(settings);
      const rules = [];
      if (s.lockdown.mode !== 'seb') return { os, lockdown: false, steps: ['This exam does not require Safe Exam Browser. Use a supported browser and follow the on-screen checks.'], restrictions: [] };
      rules.push(l.clipboard === 'allow' ? 'Copy and paste is allowed.' : l.clipboard === 'within_exam' ? 'Copy and paste works only inside the exam page.' : 'Copy and paste is not allowed.');
      rules.push(l.printing === 'allow' ? 'Printing is allowed.' : 'Printing is not allowed.');
      rules.push(l.downloads === 'block' && l.uploads === 'block' ? 'Downloading and uploading files is not allowed.' : `Allowed file types: ${(l.transferTypes || []).join(', ')} (up to ${Math.floor((l.transferMaxBytes || 0) / 1048576)} MB).`);
      rules.push(l.urlAllowlist?.length ? `You may only open: ${l.urlAllowlist.join(', ')}.` : 'You may not open other websites.');
      rules.push(`These applications must be closed: ${(l.prohibitedApps || []).join(', ')}.`);
      if (s.webcam.mode !== 'off') rules.push('Your camera will be used. Allow camera access when asked.');
      return { os, lockdown: true, steps: OS[os], restrictions: rules, ifSomethingGoesWrong: 'Do not restart the exam on another device. Contact the invigilator through the help option so your time is protected.' };
    },
  }),
);
