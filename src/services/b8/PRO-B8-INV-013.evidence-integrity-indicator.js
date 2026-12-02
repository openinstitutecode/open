import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-INV-013', key: 'b8InvIntegrity', name: 'Evidence Integrity Indicator', status: 'ui_untested', limitations: 'Verification outcomes (intact, broken chain, digest mismatch) are tested through the API with real sealed evidence and a deliberately altered event; the indicator in the page was NOT opened in a browser.' },
  (ctx) => ({
    /** A single honest state for the session's record: verified (everything re-checked and intact), degraded (something unverifiable), or broken (a check failed). Re-computed each time, never cached. */
    async indicator(p, sessionId) {
      need(ctx, p, 'live.board.view'); await oneScoped(ctx, p, sessionId); const chain = await ctx.svc.tamperLog.verify(sessionId); const ev = await rows(ctx, "SELECT id,kind FROM proctoring_evidence WHERE session_id=$1 AND state='sealed'", [sessionId]); const items = [];
      for (const e of ev) { let v; try { v = await ctx.svc.evidenceIntegrity.verify(e.id); } catch (err) { v = { ok: false, reason: String(err.message).slice(0, 80) }; } items.push({ id: e.id, kind: e.kind, ok: !!v.ok, reason: v.ok ? null : v.reason || 'failed' }); }
      const failed = items.filter((i) => !i.ok); const unfinished = (await rows(ctx, "SELECT id FROM proctoring_evidence WHERE session_id=$1 AND state IN ('uploading','delete_failed')", [sessionId])).length;
      const state = !chain.ok || failed.length ? 'broken' : unfinished ? 'degraded' : 'verified';
      return { sessionId, state, label: ctx.svc.b8UxStatusLabels.label('health', state === 'verified' ? 'ok' : state === 'degraded' ? 'degraded' : 'down'), eventChain: chain, evidence: { checked: items.length, failed: failed.map((f) => ({ id: f.id, reason: f.reason })), unfinished }, message: state === 'verified' ? 'Event log and sealed evidence were re-checked and are intact.' : state === 'degraded' ? 'Some evidence is still uploading or could not be deleted; the rest is intact.' : 'A check failed. Do not rely on this record; tell a supervisor and keep the case open.' };
    },
  }),
);
