import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { intake } from './_detector.js';

export default defineService(
  { code: 'PRO-AI-001', key: 'facePresenceModel', name: 'Face Presence Model', status: 'blackbox',
    limitations: 'No face-detection model ships with this repository. The server accepts model OUTPUT (present/absent + confidence + model name/version), enforces provenance, the policy opt-in and the minimum confidence, stores each sample, updates the presence state (PRO-CAM-005) and raises an absence indicator that the aggregator (PRO-CAM-007) turns into a review alert; all of that is tested with synthetic outputs. The in-browser estimator (public/face-detector.js) wraps the platform FaceDetector API, which many browsers do not provide (it then reports "unsupported" and sends nothing); it has NOT been run on any camera, and no accuracy, bias or lighting evaluation exists.' },
  (ctx) => ({
    async report(session, { present, confidence, modelRef }) {
      if (typeof present !== 'boolean') throw badRequest('present must be true or false');
      const r = await intake(ctx, session, 'face_presence', { modelRef, confidence, value: { present } });
      if (!r.accepted) return r;
      await ctx.svc.facePresence.observe(session, { present, confidence });
      if (!present && r.meetsThreshold) await ctx.record(session.id, { type: 'indicator_face_absent', source: 'model:' + r.modelRef.name, confidence, modelRef: r.modelRef, payload: { estimate: 'no_face_in_frame' }, clientKey: `ai1:${Math.floor(ctx.clock.now() / 2000)}` });
      return { accepted: true, meetsThreshold: r.meetsThreshold };
    },
  }),
);
