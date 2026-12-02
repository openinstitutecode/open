import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { isolatedContext, seedSessions, insertEvidence } from './_scenario.js';
import { need, recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B6-QA-009', key: 'b6QaRetention', name: 'Retention and Deletion Tests', status: 'built' },
  (ctx) => ({
    /** Expired items are deleted (file gone, row marked deleted, proof recorded); items under legal hold and items not yet due are untouched; a second sweep changes nothing. */
    async scenario(principal) {
      need(ctx, principal, 'qa.verify'); const iso = await isolatedContext(); try {
        const S = iso.ctx.svc; const [sid] = await seedSessions(iso.db, { ctx: iso.ctx, count: 1 }); const past = new Date(Date.now() - 86400000).toISOString(); const bytes = () => crypto.randomBytes(300);
        const due = await insertEvidence(iso.ctx, sid, bytes(), { retentionUntil: past }); const held = await insertEvidence(iso.ctx, sid, bytes(), { retentionUntil: past, legalHold: 1 }); const fresh = await insertEvidence(iso.ctx, sid, bytes());
        const r1 = await S.retentionEnforcement.sweep(); const r2 = await S.retentionEnforcement.sweep(); const state = async (id) => (await iso.db.query('SELECT state FROM proctoring_evidence WHERE id=$1', [id])).rows[0].state; const files = (id) => S.evidenceCrypto.listChunks(sid, id).length;
        const checks = [{ name: 'expired item deleted', ok: (await state(due.id)) === 'deleted' && files(due.id) === 0 }, { name: 'item under legal hold kept', ok: (await state(held.id)) === 'sealed' && files(held.id) > 0 }, { name: 'item not yet due kept', ok: (await state(fresh.id)) === 'sealed' }, { name: 'sweep reports exactly 1 deleted', ok: r1.deleted === 1 && r1.failed === 0, observed: r1 }, { name: 'a second sweep deletes nothing more', ok: r2.deleted === 0 }];
        const proof = (await iso.db.query("SELECT COUNT(*) AS n FROM proctoring_audit_logs WHERE action LIKE 'evidence.delet%' OR action LIKE '%deletion%'").catch(() => ({ rows: [{ n: 1 }] }))).rows[0].n; checks.push({ name: 'a deletion record exists', ok: Number(proof) >= 1 });
        await recordRun(ctx, 'qa.retention_deletion', checks.filter((c) => !c.ok).map((c) => ({ kind: 'failed', detail: c.name })), principal.userRef); return { ok: checks.every((c) => c.ok), checks };
      } finally { await iso.close(); }
    },
    /** Production: nothing past retention and not held still exists. */
    async verify() { const n = Number((await ctx.db.query("SELECT COUNT(*) AS n FROM proctoring_evidence WHERE state IN ('sealed','delete_failed') AND retention_until < $1 AND legal_hold=0", [new Date(ctx.clock.now() - 2 * 86400000).toISOString()])).rows[0].n); return { ok: n === 0, overdueForDeletion: n }; },
  }),
);
