import { defineService } from '../../kernel/define.js';
import { loadIncident } from '../../kernel/loaders.js';

export default defineService(
  { code: 'PRO-B5-INC-016', key: 'b5DecisionReversals', name: 'Decision Reversal History', status: 'built' },
  (ctx) => ({
    /** Walks the versions and reports every point where the finding or consequence changed: who changed it, from what, to what, and the recorded reason (the reopening). */
    async history(principal, incidentId) {
      await loadIncident(ctx, incidentId, principal.inst);
      const v = (await ctx.db.query('SELECT version, finding, consequence, decided_by, change_reason, created_at FROM b5_decisions WHERE incident_id=$1 ORDER BY version', [incidentId])).rows; const out = [];
      for (let i = 1; i < v.length; i++) if (v[i].finding !== v[i - 1].finding || v[i].consequence !== v[i - 1].consequence) out.push({ fromVersion: Number(v[i - 1].version), toVersion: Number(v[i].version), from: { finding: v[i - 1].finding, consequence: v[i - 1].consequence }, to: { finding: v[i].finding, consequence: v[i].consequence }, by: v[i].decided_by, reason: v[i].change_reason, at: v[i].created_at });
      return { incidentId, reversals: out, corrected: v.length - 1 - out.length };
    },
  }),
);
