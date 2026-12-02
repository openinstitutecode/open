import { defineService } from '../../kernel/define.js';
import { isolatedContext, seedSessions } from './_scenario.js';
import { need, recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B6-QA-007', key: 'b6QaDuplicateSubmission', name: 'Duplicate Submission Tests', status: 'built' },
  (ctx) => ({
    /** Ten simultaneous submit calls for one attempt, then a late retry: one submission, one receipt (identical for every caller), one hand-off event, session state submitted/closed. */
    async scenario(principal, { callers = 10 } = {}) {
      need(ctx, principal, 'qa.verify'); const iso = await isolatedContext(); try {
        const [sid] = await seedSessions(iso.db, { ctx: iso.ctx, count: 1 }); const res = await Promise.allSettled(Array.from({ length: callers }, () => iso.ctx.svc.submission.finalize(sid, 'candidate'))); const late = await iso.ctx.svc.submission.finalize(sid, 'candidate');
        const ok = res.filter((r) => r.status === 'fulfilled').map((r) => r.value.receiptCode); const subs = Number((await iso.db.query('SELECT COUNT(*) AS n FROM proctoring_submissions WHERE session_id=$1', [sid])).rows[0].n); const events = Number((await iso.db.query("SELECT COUNT(*) AS n FROM b5_events WHERE type='session.submitted'")).rows[0].n); const st = (await iso.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [sid])).rows[0].state;
        const checks = [{ name: 'exactly one submission row', ok: subs === 1, observed: subs }, { name: 'every caller got the same receipt', ok: new Set([...ok, late.receiptCode]).size === 1 }, { name: 'the late retry is reported as a duplicate', ok: late.duplicate === true }, { name: 'one hand-off event', ok: events === 1, observed: events }, { name: 'session ended in submitted or closed', ok: ['submitted', 'closed'].includes(st), observed: st }];
        await recordRun(ctx, 'qa.duplicate_submission', checks.filter((c) => !c.ok).map((c) => ({ kind: 'failed', detail: c.name })), principal.userRef); return { ok: checks.every((c) => c.ok), checks };
      } finally { await iso.close(); }
    },
    /** Production invariants: no session with two submissions, none "submitted" without a submission, none with a submission still active, no submission for a missing session. */
    async verify() {
      const q = async (s) => (await ctx.db.query(s)).rows; const f = [];
      for (const r of await q("SELECT s.id FROM proctoring_sessions s WHERE s.state IN ('submitted') AND NOT EXISTS (SELECT 1 FROM proctoring_submissions p WHERE p.session_id=s.id)")) f.push({ kind: 'submitted_without_submission', sessionId: r.id });
      for (const r of await q("SELECT s.id, s.state FROM proctoring_sessions s JOIN proctoring_submissions p ON p.session_id=s.id WHERE s.state NOT IN ('submitted','closed')")) f.push({ kind: 'submission_but_session_open', sessionId: r.id, state: r.state });
      for (const r of await q('SELECT p.session_id FROM proctoring_submissions p LEFT JOIN proctoring_sessions s ON s.id=p.session_id WHERE s.id IS NULL')) f.push({ kind: 'orphan_submission', sessionId: r.session_id }); return { ok: f.length === 0, findings: f };
    },
  }),
);
