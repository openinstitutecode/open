import { defineService } from '../../kernel/define.js';
import { ms, uuid } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-EVD-010', key: 'evidenceAudit', name: 'Evidence Access Audit', status: 'built' },
  (ctx) => ({
    /** Every attempt — allowed or denied — is recorded (append-only table). */
    async log({ evidenceId, actor, role, action, purpose = null, allowed, ip = null }) {
      await ctx.db.query('INSERT INTO proctoring_evidence_access_logs (id, evidence_id, actor, role, action, purpose, allowed, ip, at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [uuid(), evidenceId, actor, role, action, purpose, allowed ? 1 : 0, ip, ctx.nowIso()]);
    },
    async forEvidence(evidenceId) {
      return (await ctx.db.query('SELECT actor, role, action, purpose, allowed, ip, at FROM proctoring_evidence_access_logs WHERE evidence_id=$1 ORDER BY at', [evidenceId])).rows
        .map((r) => ({ ...r, allowed: !!Number(r.allowed), at: ms(r.at) }));
    },
  }),
);
