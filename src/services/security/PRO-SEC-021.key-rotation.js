import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-SEC-021', key: 'keyRotation', name: 'Data Encryption Keys', status: 'blackbox',
    limitations: 'Key custody supports env, a 0600 file (refused if group/world readable) or HashiCorp Vault KV, plus rotation with re-wrapping. Tested against a local stand-in for Vault only; NOT run against a real Vault, cloud KMS or HSM.', },
  (ctx) => ({
    /** Re-wraps every non-deleted evidence key that is not under the current active master key. The old key must stay configured until this reports zero remaining. */
    async rewrapAll(principal, { limit = 500 } = {}) {
      if (!ctx.svc.rbac.hasPermission(principal, 'config.manage')) throw forbidden('config.manage required');
      const rows = (await ctx.db.query("SELECT id, enc_key_id, wrapped_dek FROM proctoring_evidence WHERE state IN ('uploading','sealed') AND enc_key_id <> $1 LIMIT $2", [ctx.config.activeKey, limit])).rows;
      let done = 0;
      for (const r of rows) {
        const dek = ctx.svc.evidenceCrypto.unwrapDek(r.wrapped_dek, r.enc_key_id);
        await ctx.db.query('UPDATE proctoring_evidence SET wrapped_dek=$1, enc_key_id=$2 WHERE id=$3', [ctx.svc.evidenceCrypto.wrapDek(dek, ctx.config.activeKey), ctx.config.activeKey, r.id]);
        done++;
      }
      const remaining = Number((await ctx.db.query("SELECT COUNT(*) AS n FROM proctoring_evidence WHERE state IN ('uploading','sealed') AND enc_key_id <> $1", [ctx.config.activeKey])).rows[0].n);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'keys.rewrap', targetType: 'config', targetId: 'evidence-keys', details: { rewrapped: done, remaining, activeKey: ctx.config.activeKey } });
      return { rewrapped: done, remaining, activeKey: ctx.config.activeKey };
    },
    async usage() {
      return (await ctx.db.query("SELECT enc_key_id, COUNT(*) AS n FROM proctoring_evidence WHERE state IN ('uploading','sealed') GROUP BY enc_key_id")).rows.map((r) => ({ keyId: r.enc_key_id, items: Number(r.n) }));
    },
  }),
);
