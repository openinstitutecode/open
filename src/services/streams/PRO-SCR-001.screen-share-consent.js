import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { attest, latest } from '../../kernel/attest.js';

export default defineService(
  { code: 'PRO-SCR-001', key: 'screenConsent', name: 'Screen Capture Consent', status: 'blackbox',
    limitations: 'BATCH 3: the browser-side code that completes this feature (public/proctor-probe.js, public/proctor-client.js) is now written but has NOT been run in any real browser, camera, phone or throttled network, so the whole feature is untested end to end. Earlier note: Records the candidate\'s separate, explicit "I will share my screen" step (with the surface they chose) in addition to the privacy-notice acknowledgement, and can require it before any screen metrics are accepted (policy screen.requireShareGrant). The browser\'s own sharing prompt is the real permission; this service only records what the client says happened. Off by default.' },
  (ctx) => ({
    async grant(session, { surface, understood }) {
      const s = pj(session.policy_snapshot);
      if (s.screen.mode === 'off') throw badRequest('Screen capture is not part of this examination', null, 'screen_off');
      if (understood !== true) throw badRequest('understood must be true: the candidate must confirm they know what is shared');
      if (!['monitor', 'window', 'browser'].includes(surface)) throw badRequest('surface must be monitor, window or browser');
      await attest(ctx, session.id, 'screen_consent', session.student_ref, { surface, noticeVersion: s.privacy.noticeVersion });
      return { granted: true, surface };
    },
    async has(sessionId) { return !!(await latest(ctx, sessionId, 'screen_consent')); },
    /** Called before screen metrics are accepted. */
    async assertGranted(session) {
      if (pj(session.policy_snapshot).screen.requireShareGrant && !(await this.has(session.id))) throw conflict('Confirm that you will share your screen before screen capture starts', 'screen_consent_required');
    },
  }),
);
