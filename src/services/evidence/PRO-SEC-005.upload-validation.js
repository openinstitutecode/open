import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';

export const LIMITS = {
  snapshot: { mimes: ['image/jpeg', 'image/png', 'image/webp'], maxBytes: 2 * 1024 * 1024, perSession: 2000 },
  identity_image: { mimes: ['image/jpeg', 'image/png', 'image/webp'], maxBytes: 5 * 1024 * 1024, perSession: 6 },
  recording: { mimes: ['video/webm', 'video/mp4'], maxBytes: 500 * 1024 * 1024, perSession: 20 },
  audio: { mimes: ['audio/webm', 'audio/ogg', 'audio/mp4'], maxBytes: 200 * 1024 * 1024, perSession: 20 },
  screen: { mimes: ['video/webm', 'video/mp4', 'image/jpeg', 'image/png'], maxBytes: 500 * 1024 * 1024, perSession: 40 },
  log_export: { mimes: ['application/json', 'text/csv'], maxBytes: 20 * 1024 * 1024, perSession: 10 },
  note: { mimes: ['text/plain', 'application/pdf'], maxBytes: 5 * 1024 * 1024, perSession: 20 },
};

// magic-number sniffing for the first chunk: the declared MIME must match the bytes
const SIGNATURES = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP',
  'video/webm': (b) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3,
  'audio/webm': (b) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3,
  'audio/ogg': (b) => b.subarray(0, 4).toString() === 'OggS',
  'video/mp4': (b) => b.subarray(4, 8).toString() === 'ftyp',
  'audio/mp4': (b) => b.subarray(4, 8).toString() === 'ftyp',
  'application/pdf': (b) => b.subarray(0, 5).toString() === '%PDF-',
};

export default defineService(
  { code: 'PRO-SEC-005', key: 'uploadValidation', name: 'Secure Upload Validation', status: 'built' },
  (ctx) => ({
    /** Pre-upload checks: kind/MIME/size limits, collection allowed by the frozen policy, per-session cap, session state. */
    async beforeBegin(session, { kind, mime, expectedBytes }) {
      const lim = LIMITS[kind];
      if (!lim) throw badRequest(`Unsupported evidence kind "${kind}"`);
      if (!lim.mimes.includes(mime)) throw badRequest(`MIME ${mime} is not allowed for ${kind}`, { allowed: lim.mimes });
      if (!Number.isInteger(expectedBytes) || expectedBytes < 1) throw badRequest('expectedBytes must be a positive integer');
      if (expectedBytes > lim.maxBytes) throw badRequest(`File exceeds the ${lim.maxBytes} byte limit for ${kind}`, { maxBytes: lim.maxBytes }, 'too_large');
      const settings = pj(session.policy_snapshot);
      const allowed = {
        snapshot: settings.webcam.mode !== 'off' && settings.webcam.snapshotIntervalSec > 0,
        recording: settings.webcam.mode !== 'off' && (settings.webcam.liveView || settings.screen.recording),
        audio: settings.microphone.mode !== 'off',
        screen: settings.screen.mode !== 'off',
        identity_image: settings.identity.methods.some((m) => ['photo_review', 'live_review'].includes(m)) || !!settings.identity.alternative,
        log_export: true, note: true,
      }[kind];
      if (!allowed) throw forbidden(`This examination's policy does not permit collecting "${kind}" evidence`, 'collection_not_permitted');
      if (['submitted', 'closed', 'terminated', 'abandoned'].includes(session.state) && kind !== 'note' && kind !== 'log_export') throw conflict('Session is finished', 'session_finished');
      const n = Number((await ctx.db.query("SELECT COUNT(*) AS n FROM proctoring_evidence WHERE session_id=$1 AND kind=$2 AND state <> 'deleted'", [session.id, kind])).rows[0].n);
      if (n >= lim.perSession) throw conflict(`Evidence limit reached for ${kind}`, 'evidence_cap');
      return lim;
    },
    /** Content sniffing on the first bytes: the declared MIME must match the real file signature. */
    checkSignature(mime, firstBytes) {
      const f = SIGNATURES[mime];
      if (!f) return true; // text/json/csv have no magic number
      if (firstBytes.length < 12) return false;
      return f(firstBytes);
    },
  }),
);
