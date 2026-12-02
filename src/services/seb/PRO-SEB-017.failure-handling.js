import { defineService } from '../../kernel/define.js';

const GUIDANCE = {
  seb_not_detected: 'Open the exam from the link provided so that Safe Exam Browser starts. A normal browser is not allowed for this examination.',
  seb_version_too_old: 'Update Safe Exam Browser to the version named by your invigilator and try again.',
  seb_version_blocked: 'This Safe Exam Browser version is not permitted. Install the approved version.',
  os_not_supported: 'This operating system is not approved for this examination. Use an approved device or ask for the supervised alternative.',
  no_key_headers: 'The browser did not present its configuration proof. Start the exam again from the official link.',
  config_mismatch: 'The exam configuration on this device does not match the approved one. Re-download it from the official exam link.',
  config_obsolete: 'This exam configuration is out of date. Re-download it from the official exam link.',
  config_revoked: 'This exam configuration has been withdrawn. Re-download it from the official exam link.',
  no_active_keys: 'The exam lockdown settings are not ready. Contact the examination office.',
  verification_error: 'Verification could not be completed. Try again; if it persists contact support.',
};

export default defineService(
  { code: 'PRO-SEB-017', key: 'sebFailure', name: 'SEB Failure Handling', status: 'built' },
  (ctx) => ({
    /**
     * Records the failure, tells the candidate what to do and escalates to support after repeated failures.
     * A mandatory-lockdown exam is NEVER downgraded to an ordinary browser: the response always has admit:false.
     * A failed verification is a technical event, not a misconduct finding (PRO-RUL-015).
     */
    async handle(session, result) {
      await ctx.svc.sebAudit.recordFailure(session, result);
      const failures = (await ctx.db.query("SELECT COUNT(*) AS n FROM proctoring_events WHERE session_id=$1 AND type='seb_verification_failed'", [session.id])).rows[0];
      const n = Number(failures.n);
      let ticket = null;
      if (n === 3) {
        ticket = await ctx.svc.supportTickets.open({
          sessionId: session.id, kind: 'seb_launch', summary: `Repeated SEB verification failures (${result.reason})`, detail: { reason: result.reason, failures: n },
        });
      }
      return { admit: false, downgradeAllowed: false, failures: n, guidance: GUIDANCE[result.reason] || GUIDANCE.verification_error, ticket };
    },
    guidance: (reason) => GUIDANCE[reason] || GUIDANCE.verification_error,
  }),
);
