import { defineService } from '../../kernel/define.js';
import { sha256, hmacHex, safeEq, uuid } from '../../kernel/util.js';
import { forbidden, notFound } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-EVD-014', key: 'deletion', name: 'Deletion Verification', status: 'built',
    limitations: 'Files are overwritten, removed and re-checked; the data key is destroyed and a signed certificate is issued. Backups taken BEFORE deletion still hold the wrapped key and (with the master key) remain readable until they expire: follow the backup retention rule in docs/OPERATIONS.md. Physical media erasure is an infrastructure matter.', },
  (ctx) => { const svc = {
    /**
     * Deletes one evidence item and PROVES it: files removed and re-checked, key destroyed, state recorded as 'deleted'
     * with a proof hash, or as 'delete_failed' with an ops alert. Refuses while a legal hold applies.
     */
    async deleteEvidence(evidenceId, { actor = 'system', reason }) {
      const r = await ctx.svc.evidenceRegistry.get(evidenceId);
      if (r.state === 'deleted') return { deleted: true, duplicate: true };
      if (await ctx.svc.legalHold.isHeld(r.id, r.session_id)) { return { deleted: false, reason: 'legal_hold' }; }
      const gone = ctx.svc.evidenceCrypto.removeAll(r.session_id, r.id);
      const left = ctx.svc.evidenceCrypto.listChunks(r.session_id, r.id).length;
      if (!gone || left) {
        await ctx.db.query("UPDATE proctoring_evidence SET state='delete_failed' WHERE id=$1", [r.id]);
        await ctx.svc.opsAlerts.raise('evidence_delete_failed', `evidence:${r.id}`, { evidenceId: r.id, leftover: left });
        await ctx.svc.auditLog.record({ actor, role: 'service', action: 'evidence.delete_failed', targetType: 'evidence', targetId: r.id, details: { reason, leftover: left } });
        return { deleted: false, reason: 'delete_failed' };
      }
      const proof = sha256(`${r.id}|${r.sha256}|${ctx.nowIso()}|files_removed|key_destroyed`);
      await ctx.db.query("UPDATE proctoring_evidence SET state='deleted', deleted_at=$1, deletion_proof=$2, wrapped_dek='', iv=NULL, auth_tag=NULL WHERE id=$3", [ctx.nowIso(), proof, r.id]);
      await ctx.svc.auditLog.record({ actor, role: 'service', action: 'evidence.delete', targetType: 'evidence', targetId: r.id, details: { reason, proof, kind: r.kind } });
      await ctx.svc.b7DeletionPropagation?.propagate(r.id).catch(() => {});
      await ctx.svc.opsAlerts.resolve('evidence_delete_failed', `evidence:${r.id}`);
      await svc.issueCertificate(r, 'verified', { filesRemaining: 0, keyDestroyed: true, overwrittenBeforeUnlink: true, proof });
      return { deleted: true, proof };
    },
    /** Signed record that deletion was verified (files re-listed empty, data key destroyed). Verifiable later without the evidence. */
    async issueCertificate(r, outcome, detail) {
      const id = uuid(); const body = JSON.stringify({ id, evidenceId: r.id, sessionId: r.session_id, outcome, detail, at: ctx.nowIso() });
      await ctx.db.query('INSERT INTO deletion_certificates (id, evidence_id, session_id, outcome, detail, signature, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, r.id, r.session_id, outcome, JSON.stringify({ body: JSON.parse(body), kind: r.kind }), hmacHex(ctx.config.tokenSecret, body), ctx.nowIso()]); return id;
    },
    async certificate(principal, evidenceId) {
      await ctx.svc.rbac.authorize(principal, 'audit.view');
      const row = (await ctx.db.query('SELECT * FROM deletion_certificates WHERE evidence_id=$1 ORDER BY created_at DESC LIMIT 1', [evidenceId])).rows[0]; if (!row) throw notFound('No deletion certificate for that evidence');
      const d = typeof row.detail === 'string' ? JSON.parse(row.detail) : row.detail; const valid = safeEq(hmacHex(ctx.config.tokenSecret, JSON.stringify(d.body)), row.signature);
      return { certificate: d.body, signature: row.signature, signatureValid: valid, note: 'Copies inside backups taken before deletion still contain the wrapped key; see docs/OPERATIONS.md for the backup retention rule.' };
    },
  }; return svc; },
);
