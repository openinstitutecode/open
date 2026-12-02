import { defineService } from '../../kernel/define.js';
import { conflict, notFound } from '../../kernel/errors.js';
import { need, one, rows, put, nowIso } from './_util.js';
import { ms } from '../../kernel/util.js';

/** The lifecycle as the rest of the system sees it. The database column only knows four values; the others are derived from related records, so no existing constraint needs to change. */
export const TRANSITIONS = { uploading: ['scanning', 'sealed', 'deleted'], scanning: ['sealed', 'quarantined'], quarantined: ['sealed', 'pending_deletion'], sealed: ['held', 'expired', 'pending_deletion'], held: ['sealed', 'expired'], expired: ['pending_deletion', 'held'], pending_deletion: ['deleted', 'delete_failed'], delete_failed: ['pending_deletion', 'deleted'], deleted: [] };

export default defineService(
  { code: 'PRO-B7-EVD-027', key: 'b7EvidenceLifecycle', name: 'Evidence Lifecycle State Machine', status: 'built' },
  (ctx) => ({
    transitions() { return TRANSITIONS; },
    legal(from, to) { return (TRANSITIONS[from] || []).includes(to); },
    /** Current lifecycle state derived from the evidence row, its quarantine record and legal holds. */
    async stateOf(evidenceId) {
      const e = await one(ctx, 'SELECT id,session_id,state,retention_until,legal_hold FROM proctoring_evidence WHERE id=$1', [evidenceId]); if (!e) throw notFound('No such evidence item'); if (e.state === 'deleted') return 'deleted'; if (e.state === 'delete_failed') return 'delete_failed'; if (e.state === 'uploading') return 'uploading';
      const q = await one(ctx, 'SELECT state FROM b6_quarantine WHERE evidence_id=$1', [evidenceId]); if (q?.state === 'quarantined') return 'quarantined'; if (q?.state === 'scanning') return 'scanning';
      const hold = Number(e.legal_hold) === 1 || !!(await ctx.svc.legalHold.isHeld(e.id, e.session_id)); if (hold) return 'held'; if (e.retention_until && ctx.clock.now() > ms(e.retention_until)) return 'expired'; return 'sealed';
    },
    /** Logs an observed transition after checking it is one the machine allows from the current derived state. The log is the history; it does not itself change the evidence. */
    async record(principal, evidenceId, to, reason = '') {
      need(ctx, principal, 'evidence.admin'); const from = await this.stateOf(evidenceId); if (from === to) return { unchanged: true, state: to }; if (!this.legal(from, to)) throw conflict(`evidence cannot go from ${from} to ${to}`, 'illegal_evidence_transition', { allowed: TRANSITIONS[from] });
      await put(ctx, 'b7_evidence_lifecycle', { evidence_id: evidenceId, from_state: from, to_state: to, actor: principal.userRef, reason: String(reason).slice(0, 200), at: nowIso(ctx) }); return { from, to };
    },
    async history(evidenceId) { return rows(ctx, 'SELECT from_state,to_state,actor,reason,at FROM b7_evidence_lifecycle WHERE evidence_id=$1 ORDER BY at', [evidenceId]); },
    /** Counts by derived state, across all evidence: the operator's one-glance inventory. */
    async census(principal) { need(ctx, principal, 'evidence.admin'); const all = await rows(ctx, 'SELECT id FROM proctoring_evidence LIMIT 5000'); const out = {}; for (const r of all) { const s = await this.stateOf(r.id); out[s] = (out[s] || 0) + 1; } return { total: all.length, byState: out }; },
  }),
);
