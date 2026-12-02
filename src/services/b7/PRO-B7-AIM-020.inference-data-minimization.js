import { defineService } from '../../kernel/define.js';
import { need, rows } from './_util.js';
import { pj } from '../../kernel/util.js';

const FORBIDDEN_KEYS = /^(image|imageBase64|frame|pixels|audio|audioSamples|samples|waveform|faceEmbedding|embedding|landmarks|biometric|template)$/i;
const KEEP = { face_presence: ['present', 'confidence', 'faceCount'], multiple_faces: ['faceCount', 'confidence'], obstruction: ['obstructed', 'confidence', 'coverage'], head_pose: ['yaw', 'pitch', 'roll', 'sustainedMs', 'confidence'], audio_activity: ['active', 'level', 'durationMs', 'confidence'], screen_anomaly: ['score', 'confidence', 'kind'] };

export default defineService(
  { code: 'PRO-B7-AIM-020', key: 'b7InferenceMinimization', name: 'Sensitive Inference Data Minimization', status: 'built' },
  (ctx) => ({
    /** What may be stored from an inference result: only the named outcome fields for that capability. Raw frames, audio, embeddings and landmarks are dropped, and the dropped field names are returned so the caller can log that minimisation happened. */
    minimise(capability, result) {
      const keep = KEEP[capability]; if (!keep) return { kept: {}, dropped: Object.keys(result || {}), unknownCapability: true }; const kept = {}, dropped = [];
      for (const [k, v] of Object.entries(result || {})) { if (keep.includes(k) && (typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40))) kept[k] = v; else dropped.push(k); } return { kept, dropped };
    },
    /** Audit: finds stored events whose payloads hold biometric-style or raw-media keys, which should never be persisted. */
    async audit(principal, { limit = 5000 } = {}) {
      need(ctx, principal, 'privacy.manage'); const r = await rows(ctx, "SELECT id,session_id,type,payload FROM proctoring_events WHERE category='ai' OR type LIKE 'indicator_%' ORDER BY occurred_at DESC LIMIT $1", [Math.min(20000, limit)]); const hits = [];
      const walk = (o, path = '') => { if (!o || typeof o !== 'object') return []; return Object.entries(o).flatMap(([k, v]) => (FORBIDDEN_KEYS.test(k) ? [`${path}${k}`] : walk(v, `${path}${k}.`))); };
      for (const e of r) { const keys = walk(pj(e.payload, {})); if (keys.length) hits.push({ eventId: e.id, sessionId: e.session_id, type: e.type, keys }); } return { examined: r.length, violations: hits.length, sample: hits.slice(0, 20) };
    },
  }),
);
