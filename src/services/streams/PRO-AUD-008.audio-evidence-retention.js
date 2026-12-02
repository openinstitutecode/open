import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { ms } from '../../kernel/util.js';

export const AUDIO_MAX_DAYS = 90;

export default defineService(
  { code: 'PRO-AUD-008', key: 'audioRetention', name: 'Audio Evidence Retention', status: 'built' },
  (ctx) => ({
    /** Audio is more sensitive than other evidence: stricter access (officers, supervisors, reviewers, or the assigned invigilator) and a hard retention cap. */
    async assertAccess(principal, ev) {
      const broad = principal.roles.some((r) => ['exam_officer', 'supervisor', 'reviewer'].includes(r));
      if (broad) return true;
      if (principal.roles.includes('invigilator') && await ctx.svc.rbac.authorize(principal, 'audio.live.view', { sessionId: ev.session_id }).then(() => true, () => false)) return true;
      throw forbidden('Audio evidence is restricted to examination officers, supervisors, reviewers and the assigned invigilator', 'audio_access_restricted');
    },
    /** Shortens any audio evidence whose retention exceeds the cap, unless a legal hold applies. Safe to run repeatedly. */
    async enforceCaps() {
      const rows = (await ctx.db.query("SELECT id, created_at, retention_until, legal_hold FROM proctoring_evidence WHERE kind='audio' AND state IN ('uploading','sealed')")).rows;
      let shortened = 0;
      for (const r of rows) {
        if (Number(r.legal_hold)) continue;
        const cap = ms(r.created_at) + AUDIO_MAX_DAYS * 86400000;
        if (ms(r.retention_until) > cap) { await ctx.db.query('UPDATE proctoring_evidence SET retention_until=$1 WHERE id=$2', [new Date(cap).toISOString(), r.id]); shortened++; }
      }
      return { shortened, capDays: AUDIO_MAX_DAYS };
    },
    async schedule(sessionId) {
      const rows = (await ctx.db.query("SELECT id, retention_until, legal_hold, state FROM proctoring_evidence WHERE session_id=$1 AND kind='audio' ORDER BY captured_at", [sessionId])).rows;
      const now = ctx.clock.now();
      return rows.map((r) => ({ evidenceId: r.id, state: r.state, deletesAt: ms(r.retention_until), daysLeft: Math.ceil((ms(r.retention_until) - now) / 86400000), legalHold: !!Number(r.legal_hold) }));
    },
    validate(settings) {
      const d = settings.evidence?.retentionDays?.audio;
      return d > AUDIO_MAX_DAYS ? [{ severity: 'warning', path: 'evidence.retentionDays.audio', message: `Audio retention above ${AUDIO_MAX_DAYS} days will be shortened automatically` }] : [];
    },
  }),
);
