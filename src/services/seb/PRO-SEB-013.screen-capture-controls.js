import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { lockdownOf } from './_lockdown.js';

const KINDS = ['screenshot', 'screen_recording', 'screen_sharing', 'display_mirroring'];

export default defineService(
  { code: 'PRO-SEB-013', key: 'screenCaptureControls', name: 'Screen-Capture Controls', status: 'blackbox',
    limitations: 'PrintScreen is detected and reported in the page (tested in Chromium); screen recording and mirroring by other software cannot be seen from a web page. Needs SEB/OS controls. Not run with a real client.', },
  (ctx) => ({
    async evaluate(session, { kind }) {
      if (!KINDS.includes(kind)) throw badRequest(`kind must be one of ${KINDS.join(', ')}`);
      const mode = lockdownOf(session).screenCapture || 'block';
      if (mode === 'allow') return { allowed: true, policy: mode };
      await ctx.record(session.id, { type: 'screen_capture_attempt', source: 'server:capture-controls', payload: { kind, policy: mode } });
      return { allowed: false, policy: mode };
    },
  }),
);
