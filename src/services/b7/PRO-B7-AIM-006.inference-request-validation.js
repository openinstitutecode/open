import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';

/** What each capability may be sent. Limits are deliberately small: the service receives features and cropped frames, never whole recordings. */
export const SPECS = {
  face_presence: { kind: 'image', maxBytes: 262144, maxSide: 640 }, multiple_faces: { kind: 'image', maxBytes: 262144, maxSide: 640 }, obstruction: { kind: 'image', maxBytes: 262144, maxSide: 640 },
  head_pose: { kind: 'features', length: 6 }, audio_activity: { kind: 'features', length: 32 }, screen_anomaly: { kind: 'features', length: 16 },
};

export default defineService(
  { code: 'PRO-B7-AIM-006', key: 'b7InferenceValidation', name: 'Inference Request Validation', status: 'built' },
  () => ({
    /** Refuses a request before any model sees it: unknown capability, wrong shape, oversize, NaN/Infinity, nested objects, or a session reference that is not an id. Returns the cleaned request. */
    validate(req) {
      if (!req || typeof req !== 'object') throw badRequest('request must be an object'); const spec = SPECS[req.capability]; if (!spec) throw badRequest(`unknown capability ${String(req.capability).slice(0, 40)}`, { allowed: Object.keys(SPECS) }, 'unknown_capability'); if (!/^[\w-]{1,64}$/.test(String(req.sessionId || ''))) throw badRequest('sessionId must be an id');
      const out = { capability: req.capability, sessionId: String(req.sessionId) };
      if (spec.kind === 'features') { const f = req.features; if (!Array.isArray(f) || f.length !== spec.length) throw badRequest(`features must be a list of ${spec.length} numbers`); if (!f.every((x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) < 1e6)) throw badRequest('features must be finite numbers', null, 'bad_feature'); out.features = f; }
      else { const b = req.imageBase64; if (typeof b !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(b)) throw badRequest('imageBase64 must be base64'); const bytes = Math.floor((b.length * 3) / 4); if (bytes > spec.maxBytes) throw badRequest(`image larger than ${spec.maxBytes} bytes`, null, 'too_large'); const w = Number(req.width), h = Number(req.height); if (!Number.isInteger(w) || !Number.isInteger(h) || w < 16 || h < 16 || Math.max(w, h) > spec.maxSide) throw badRequest(`width and height must be whole numbers from 16 to ${spec.maxSide}`); out.imageBase64 = b; out.width = w; out.height = h; }
      return out;
    },
  }),
);
