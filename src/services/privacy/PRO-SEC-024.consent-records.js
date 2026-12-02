import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { j, pj, uuid } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-SEC-024', key: 'consents', name: 'Consent and Lawful Basis Records', status: 'built' },
  (ctx) => ({
    notice(session, locale) {
      const settings = pj(session.policy_snapshot);
      return { ...ctx.svc.privacyNotice.render(settings, locale || settings.privacy?.locale || 'en'), requiredAcknowledgements: ctx.svc.privacyNotice.requiredAcknowledgements(settings) };
    },
    /**
     * Stores WHAT was shown (hash of the exact notice text) and what was acknowledged, plus the lawful basis from the
     * frozen policy. An acknowledgement record documents notice and permissions; it does not by itself establish that
     * processing is lawful (the basis and DPIA are institutional decisions — see docs/PRIVACY.md).
     */
    async record(session, { noticeHash, acknowledgements = [], locale }, ip = null) {
      const settings = pj(session.policy_snapshot);
      const shown = this.notice(session, locale);
      if (noticeHash !== shown.hash) throw conflict('The notice changed or does not match what you were shown; reload and read it again', 'notice_mismatch');
      const required = ctx.svc.privacyNotice.requiredAcknowledgements(settings);
      const missing = required.filter((r) => !acknowledgements.includes(r));
      if (missing.length) throw badRequest(`Missing acknowledgements: ${missing.join(', ')}`, { missing });
      try {
        await ctx.db.query('INSERT INTO consents (id, session_id, notice_version, notice_hash, lawful_basis, locale, acknowledgements, accepted_at, ip) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [uuid(), session.id, shown.version, shown.hash, settings.privacy.lawfulBasis, shown.locale, j(acknowledgements), ctx.nowIso(), ip]);
      } catch (e) { if (!ctx.db.isUniqueViolation(e)) throw e; }
      await ctx.record(session.id, { type: 'consent_recorded', payload: { noticeVersion: shown.version, noticeHash: shown.hash, lawfulBasis: settings.privacy.lawfulBasis } });
      return { recorded: true, noticeHash: shown.hash };
    },
    async has(sessionId) {
      return !!(await ctx.db.query('SELECT id FROM consents WHERE session_id=$1', [sessionId])).rows[0];
    },
  }),
);
