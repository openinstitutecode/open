import { defineService } from '../../kernel/define.js';
import { recent, store } from '../ai/_detector.js';

const VOTES = 3;

export default defineService(
  { code: 'PRO-CAM-005', key: 'facePresence', name: 'Face Presence Detection', status: 'blackbox',
    limitations: 'The state machine is real and tested: a majority vote over the last three model outputs decides present/absent, transitions are recorded once, and the review summary reports ratios, never images. The detection itself comes from a client or external model (PRO-AI-001); this repository ships none, and the browser estimator (public/face-detector.js) has NOT been run on a camera. Presence is an estimate and is wrong for dark skin tones, low light, masks, glare and unusual angles unless evaluated per device and group (PRO-AI-013, PRO-QA-012).' },
  (ctx) => ({
    async observe(session, { present, confidence = null }) {
      const last = (await recent(ctx, session.id, 'face_presence', { limit: VOTES }));
      const yes = last.filter((s) => s.present).length;
      const state = last.length < 2 ? (present ? 'present' : 'absent') : yes * 2 > last.length ? 'present' : 'absent';
      const prev = (await recent(ctx, session.id, 'face_state', { limit: 1 }))[0];
      if (prev?.state === state) return { state, changed: false };
      await store(ctx, session.id, 'face_state', { state });
      if (prev) await ctx.record(session.id, { type: 'face_presence_changed', source: 'server:presence-vote', confidence, payload: { from: prev.state, to: state, votes: last.length } });
      return { state, changed: !!prev };
    },
    /** Review summary over the whole attempt (or a window). */
    async summary(sessionId, { windowMs = null } = {}) {
      const since = windowMs ? ctx.clock.now() - windowMs : 0;
      const samples = await recent(ctx, sessionId, 'face_presence', { limit: 5000, sinceMs: since });
      const states = await recent(ctx, sessionId, 'face_state', { limit: 500, sinceMs: since });
      const present = samples.filter((s) => s.present).length;
      return { samples: samples.length, presentRatio: samples.length ? +(present / samples.length).toFixed(3) : null, transitions: Math.max(0, states.length - 1), currentState: states.at(-1)?.state ?? 'unknown', note: 'estimate from a model; not evidence of misconduct' };
    },
  }),
);
