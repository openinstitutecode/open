import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { attest, latest } from '../../kernel/attest.js';

export default defineService(
  { code: 'PRO-CAM-004', key: 'candidatePreview', name: 'Candidate Preview', status: 'built' },
  (ctx) => ({
    /** The candidate states that they saw their own camera image, with the size and frames the browser actually rendered. Refused when the webcam is not part of the exam. */
    async confirm(session, { seenSelf, framesShown, width, height }) {
      const s = pj(session.policy_snapshot);
      if (s.webcam.mode === 'off') throw conflict('The webcam is not part of this examination', 'webcam_off');
      if (seenSelf !== true) throw badRequest('seenSelf must be true: confirm that you can see your own camera image');
      if (!Number.isFinite(framesShown) || framesShown < 5) throw badRequest('The preview must have rendered at least 5 frames');
      if (!(width >= 320 && height >= 240)) throw badRequest('The preview is too small to be meaningful (minimum 320x240)');
      await attest(ctx, session.id, 'camera_preview_confirmed', session.student_ref, { width, height, framesShown });
      return { confirmed: true, notice: 'Your camera image is only shown to you now. During the exam it is used as described in your privacy notice.' };
    },
    /** A confirmation goes stale when the candidate later switches camera (PRO-CAM-002), because they have not seen the new image. */
    async confirmed(sessionId) {
      const p = await latest(ctx, sessionId, 'camera_preview_confirmed');
      if (!p) return false;
      const sel = await latest(ctx, sessionId, 'camera_selection');
      return !sel || p.at >= sel.at;
    },
    async assertConfirmed(session) {
      if (pj(session.policy_snapshot).webcam.requirePreview && !(await this.confirmed(session.id))) throw conflict('Check your camera preview first', 'preview_required');
    },
  }),
);
