import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { hmacHex, stable } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-EVD-009', key: 'evidenceExport', name: 'Controlled Export', status: 'built' },
  (ctx) => ({
    /**
     * Builds a signed export manifest for a session's sealed evidence (metadata + SHA-256 + size, no bytes). Each
     * file is then downloaded with action "export", which is separately authorised and logged. The manifest carries an
     * HMAC so a recipient can detect edits, and lists who exported it, why and when.
     */
    async manifest(principal, sessionId, { purpose, evidenceIds = null }) {
      await ctx.svc.rbac.authorize(principal, 'evidence.export', { sessionId });
      ctx.svc.purposeLimitation.assertAllowed(principal, purpose);
      const all = (await ctx.svc.evidenceRegistry.list(sessionId)).filter((e) => e.state === 'sealed');
      const items = evidenceIds ? all.filter((e) => evidenceIds.includes(e.id)) : all;
      const s = (await ctx.db.query('SELECT exam_id, policy_hash FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      const chain = await ctx.svc.tamperLog.verify(sessionId);
      const body = {
        version: 1, sessionId, examId: s.exam_id, policyHash: s.policy_hash, exportedBy: principal.userRef, exportedAt: ctx.clock.now(), purpose,
        eventChainVerified: chain.ok,
        items: items.map((e) => ({ id: e.id, kind: e.kind, mime: e.mime, sizeBytes: e.sizeBytes, sha256: e.sha256, capturedAt: e.capturedAt, legalHold: e.legalHold })),
      };
      const signature = hmacHex(ctx.config.tokenSecret, 'export|' + stable(body));
      for (const e of items) await ctx.svc.evidenceAudit.log({ evidenceId: e.id, actor: principal.userRef, role: principal.roles[0], action: 'export_manifest', purpose, allowed: true });
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'evidence.export_manifest', targetType: 'session', targetId: sessionId, details: { purpose, count: items.length } });
      return { manifest: body, signature };
    },
    verifyManifest({ manifest, signature }) {
      return hmacHex(ctx.config.tokenSecret, 'export|' + stable(manifest)) === signature;
    },
  }),
);
