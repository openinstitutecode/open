import { defineService } from '../../kernel/define.js';

export const ALLOWED_METHODS = ['roster', 'photo_review', 'live_review', 'manual_fallback', 'alternative'];

export default defineService(
  { code: 'PRO-ID-012', key: 'biometricControls', name: 'Biometric Processing Controls', status: 'built' },
  (ctx) => ({
    /** Policy gate: only human-reviewed identity methods exist. Face-matching, face-embedding, fingerprint, voice-print or any other biometric method is refused. */
    validate(settings, add) {
      const id = settings.identity || {};
      for (const m of id.methods || []) if (!ALLOWED_METHODS.includes(m)) add('error', 'identity.methods', `Identity method "${m}" is not supported: biometric identification is not available in this system`);
      for (const k of ['biometric', 'faceMatch', 'faceEmbedding', 'voicePrint']) if (id[k]) add('error', `identity.${k}`, 'Biometric processing is not available in this system');
    },
    /** Evidence that holds in the data: every non-roster check that passed or failed was decided by a named human reviewer. */
    async audit() {
      const rows = (await ctx.db.query("SELECT id, method, status, reviewer FROM identity_checks WHERE method <> 'roster' AND status IN ('passed','failed','manual_passed')")).rows;
      const automated = rows.filter((r) => !r.reviewer);
      const bio = (await ctx.db.query("SELECT id FROM proctoring_evidence WHERE kind IN ('face_template','face_embedding','voice_print')")).rows;
      return { decidedChecks: rows.length, automatedDecisions: automated.map((r) => r.id), biometricTemplates: bio.length, ok: automated.length === 0 && bio.length === 0 };
    },
  }),
);
