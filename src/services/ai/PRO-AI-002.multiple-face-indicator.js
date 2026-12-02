import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { intake } from './_detector.js';

export default defineService(
  { code: 'PRO-AI-002', key: 'multipleFaceIndicator', name: 'Multiple Face Indicator', status: 'blackbox',
    limitations: 'Accepts a face COUNT from a model with provenance (no model ships here), applies the policy opt-in and confidence threshold, stores the sample and emits a per-frame indicator that PRO-CAM-006 aggregates into one review item (three within 60 s). Tested with synthetic counts only. The browser estimator (public/face-detector.js, platform FaceDetector API) has NOT been run on a camera; it cannot say who an extra face belongs to and posters or screens showing faces are known false-positive sources.' },
  (ctx) => ({
    async report(session, { faces, confidence, modelRef }) {
      if (!Number.isInteger(faces) || faces < 0 || faces > 20) throw badRequest('faces must be an integer from 0 to 20');
      const r = await intake(ctx, session, 'face_count', { modelRef, confidence, value: { faces } });
      if (!r.accepted) return r;
      if (faces > 1 && r.meetsThreshold) await ctx.record(session.id, { type: 'indicator_multiple_faces', source: 'model:' + r.modelRef.name, confidence, modelRef: r.modelRef, payload: { faces }, clientKey: `ai2:${Math.floor(ctx.clock.now() / 2000)}` });
      return { accepted: true, meetsThreshold: r.meetsThreshold, flagged: faces > 1 && r.meetsThreshold };
    },
  }),
);
