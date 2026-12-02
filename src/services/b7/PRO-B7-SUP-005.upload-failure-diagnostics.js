import { defineService } from '../../kernel/define.js';
import { rows } from './_util.js';
import { sessionFor } from './_support.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B7-SUP-005', key: 'b7SupUploads', name: 'Upload Failure Diagnostics', status: 'blackbox', limitations: 'Diagnostics are tested through the API with seeded evidence rows and chunk files; the browser page was NOT opened in a browser.' },
  (ctx) => ({
    /** Upload state of a session's recordings without revealing what they contain: kind, progress, age, whether the stored bytes agree with the counter, and what to do. Content, hashes and screening reasons are never shown to support. */
    async diagnose(principal, sessionId) {
      await sessionFor(ctx, principal, sessionId); const ev = await rows(ctx, "SELECT id,kind,state,expected_bytes,received_bytes,created_at FROM proctoring_evidence WHERE session_id=$1 AND state <> 'deleted' ORDER BY created_at DESC LIMIT 100", [sessionId]); const out = [];
      for (const e of ev) { const pct = Number(e.expected_bytes) ? Math.round((100 * Number(e.received_bytes)) / Number(e.expected_bytes)) : 0; const ageMin = Math.round((ctx.clock.now() - ms(e.created_at)) / 60000); let note = null, action = 'none';
        if (e.state === 'uploading') { const d = ctx.svc.b7UploadRecovery.inspectChunks(sessionId, e.id); const mismatch = d.contiguousBytes !== Number(e.received_bytes); if (ageMin > 30) { action = mismatch ? 'ask_engineering_to_repair_counter' : 'ask_candidate_to_keep_page_open_or_retry'; note = `stuck at ${pct}% for ${ageMin} minutes`; } else { action = 'wait'; note = 'in progress'; } if (d.gaps.length) { action = 'ask_engineering'; note = `${note}; missing parts on disk`; } }
        else if (e.state === 'delete_failed') { action = 'ask_engineering'; note = 'deletion did not complete'; } out.push({ id: e.id, kind: e.kind, state: e.state, percent: pct, ageMinutes: ageMin, note, action }); }
      const held = await rows(ctx, "SELECT q.evidence_id FROM b6_quarantine q JOIN proctoring_evidence e ON e.id=q.evidence_id WHERE e.session_id=$1 AND q.state='quarantined'", [sessionId]);
      return { sessionId, items: out, problems: out.filter((x) => x.action !== 'none' && x.action !== 'wait').length, awaitingReview: held.length, summary: { sealed: out.filter((x) => x.state === 'sealed').length, uploading: out.filter((x) => x.state === 'uploading').length } };
    },
  }),
);
