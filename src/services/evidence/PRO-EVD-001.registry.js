import { defineService } from '../../kernel/define.js';
import { badRequest, notFound } from '../../kernel/errors.js';
import { iso, ms, uuid } from '../../kernel/util.js';

export const evidenceDto = (r) => ({
  id: r.id, sessionId: r.session_id, kind: r.kind, source: r.source, mime: r.mime, state: r.state,
  sizeBytes: r.size_bytes === null ? null : Number(r.size_bytes), receivedBytes: Number(r.received_bytes), expectedBytes: Number(r.expected_bytes),
  sha256: r.sha256, capturedAt: ms(r.captured_at), eventId: r.event_id, retentionClass: r.retention_class,
  retentionUntil: ms(r.retention_until), legalHold: !!Number(r.legal_hold), policyHash: r.policy_hash,
});

export default defineService(
  { code: 'PRO-EVD-001', key: 'evidenceRegistry', name: 'Evidence Registry', status: 'built' },
  (ctx) => ({
    /** Registers an item (state "uploading") with a fresh data key; the bytes arrive through the resumable upload service. */
    async begin(session, { kind, source, mime, expectedBytes, declaredSha256 = null, eventId = null, capturedAt = null }) {
      await ctx.svc.uploadValidation.beforeBegin(session, { kind, mime, expectedBytes });
      if (declaredSha256 !== null && !/^[0-9a-f]{64}$/i.test(declaredSha256)) throw badRequest('declaredSha256 must be 64 hex characters');
      if (kind === 'snapshot') await ctx.svc.snapshots.authorize(session);
      if (eventId) {
        const e = (await ctx.db.query('SELECT id FROM proctoring_events WHERE id=$1 AND session_id=$2', [eventId, session.id])).rows[0];
        if (!e) throw badRequest('eventId does not belong to this session');
      }
      const meta = ctx.svc.evidenceMetadata.build(session, { kind, source: source || 'client', mime, eventId, clientCapturedAt: capturedAt });
      const km = ctx.svc.evidenceCrypto.newKeyMaterial();
      const id = uuid();
      await ctx.db.query(
        `INSERT INTO proctoring_evidence (id, session_id, kind, source, mime, expected_bytes, received_bytes, declared_sha256, storage_key, enc_key_id, wrapped_dek, state, captured_at, event_id, policy_hash, retention_class, retention_until, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,0,$7,$8,$9,$10,'uploading',$11,$12,$13,$14,$15,$16)`,
        [id, session.id, kind, meta.source, mime, expectedBytes, declaredSha256 && declaredSha256.toLowerCase(), `${session.id}/${id}`, km.keyId, km.wrappedDek, iso(meta.capturedAt), eventId, meta.policyHash, meta.retentionClass, meta.retentionUntil, ctx.nowIso()]);
      return { id, retentionUntil: meta.retentionUntil, timeFlagged: meta.timeFlagged };
    },
    async get(id) {
      const r = (await ctx.db.query('SELECT * FROM proctoring_evidence WHERE id=$1', [id])).rows[0];
      if (!r) throw notFound('evidence not found');
      return r;
    },
    async list(sessionId, { includeDeleted = false } = {}) {
      return (await ctx.db.query('SELECT * FROM proctoring_evidence WHERE session_id=$1 ORDER BY captured_at', [sessionId])).rows
        .filter((r) => includeDeleted || r.state !== 'deleted').map(evidenceDto);
    },
  }),
);
