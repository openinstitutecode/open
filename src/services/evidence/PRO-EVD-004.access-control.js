import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-EVD-004', key: 'evidenceAccess', name: 'Restricted Evidence Access', status: 'built' },
  (ctx) => ({
    /**
     * Decrypts evidence for an authorised human. Rules:
     *  - a stated purpose is mandatory and recorded
     *  - identity images need identity.review (or officer export rights); other kinds need evidence.view
     *  - invigilators only see evidence of sessions assigned to them
     *  - the access attempt is logged whether it succeeds or not (PRO-EVD-010)
     *  - the stored hash is re-verified before bytes are released, so tampered evidence is never served
     */
    async read(principal, evidenceId, { purpose, action = 'view', ip = null }) {
      const r = await ctx.svc.evidenceRegistry.get(evidenceId);
      const deny = async (why) => { await ctx.svc.evidenceAudit.log({ evidenceId, actor: principal.userRef, role: principal.roles[0], action, purpose, allowed: false, ip }); throw forbidden(why, 'evidence_access_denied'); };
      try { ctx.svc.purposeLimitation.assertAllowed(principal, purpose); } catch (e) { await ctx.svc.evidenceAudit.log({ evidenceId, actor: principal.userRef, role: principal.roles[0], action, purpose: String(purpose || '').slice(0, 200), allowed: false, ip }); throw e; }
      const perm = r.kind === 'identity_image' ? 'identity.review' : action === 'export' ? 'evidence.export' : 'evidence.view';
      try { await ctx.svc.rbac.authorize(principal, perm, { sessionId: r.session_id }); } catch (e) { return deny(e.message); }
      if (r.kind === 'audio') { try { await ctx.svc.audioRetention.assertAccess(principal, r); } catch (e) { return deny(e.message); } } // PRO-AUD-008
      if (r.state !== 'sealed') return deny(`Evidence is ${r.state}`);
      try { await ctx.svc.b6Quarantine?.assertTrusted(r.id); } catch (e) { return deny(e.message); }
      const dek = ctx.svc.evidenceCrypto.unwrapDek(r.wrapped_dek, r.enc_key_id);
      let bytes;
      try { bytes = ctx.svc.evidenceCrypto.readAll(dek, r.session_id, r.id, r.size_bytes); }
      catch (e) { await ctx.svc.evidenceAudit.log({ evidenceId, actor: principal.userRef, role: principal.roles[0], action, purpose: `${purpose} [INTEGRITY FAILURE]`, allowed: false, ip }); await ctx.record(r.session_id, { type: 'integrity_failure', payload: { evidenceId, error: e.message } }); throw forbidden('Evidence failed its integrity check and was not released', 'evidence_corrupt'); }
      const { createHash } = await import('node:crypto');
      if (createHash('sha256').update(bytes).digest('hex') !== r.sha256) return deny('Evidence hash mismatch');
      await ctx.svc.evidenceAudit.log({ evidenceId, actor: principal.userRef, role: principal.roles[0], action, purpose, allowed: true, ip });
      return { bytes, mime: r.mime, sha256: r.sha256, kind: r.kind };
    },
  }),
);
