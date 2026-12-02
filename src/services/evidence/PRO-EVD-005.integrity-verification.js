import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-EVD-005', key: 'evidenceIntegrity', name: 'Evidence Integrity Verification', status: 'built' },
  (ctx) => ({
    /** Re-reads and re-hashes one sealed item without releasing it to anyone. */
    async verify(evidenceId) {
      const r = await ctx.svc.evidenceRegistry.get(evidenceId);
      if (r.state !== 'sealed') return { ok: false, reason: `state_${r.state}` };
      try {
        const dek = ctx.svc.evidenceCrypto.unwrapDek(r.wrapped_dek, r.enc_key_id);
        const bytes = ctx.svc.evidenceCrypto.readAll(dek, r.session_id, r.id, r.size_bytes);
        const sha = crypto.createHash('sha256').update(bytes).digest('hex');
        return sha === r.sha256 ? { ok: true } : { ok: false, reason: 'hash_mismatch' };
      } catch (e) { return { ok: false, reason: 'unreadable', detail: e.message }; }
    },
    /** Scheduler job: verifies a bounded batch (oldest-verified first is approximated by id order) and raises an ops alert on failure. */
    async sweep({ limit = 50 } = {}) {
      const rows = (await ctx.db.query("SELECT id, session_id FROM proctoring_evidence WHERE state='sealed' ORDER BY created_at DESC LIMIT $1", [limit])).rows;
      const bad = [];
      for (const r of rows) {
        const v = await this.verify(r.id);
        if (!v.ok) { bad.push({ id: r.id, ...v }); await ctx.svc.opsAlerts.raise('evidence_integrity', `evidence:${r.id}`, { evidenceId: r.id, sessionId: r.session_id, reason: v.reason }); }
      }
      return { checked: rows.length, failures: bad };
    },
  }),
);
