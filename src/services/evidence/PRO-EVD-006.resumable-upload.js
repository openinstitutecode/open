import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { ms } from '../../kernel/util.js';

const MAX_CHUNK = 8 * 1024 * 1024;

export default defineService(
  { code: 'PRO-EVD-006', key: 'uploads', name: 'Evidence Upload Recovery', status: 'built' },
  (ctx) => ({
    /** Where should the client continue? Survives connection loss and server restarts (offset comes from the database). */
    async status(evidenceId) {
      const r = await ctx.svc.evidenceRegistry.get(evidenceId);
      return { state: r.state, receivedBytes: Number(r.received_bytes), expectedBytes: Number(r.expected_bytes) };
    },

    /**
     * Appends one chunk at an exact offset. A retry of a chunk the server already has (offset < received) is
     * acknowledged without writing; a gap (offset > received) is refused with the offset to resume from.
     * The first chunk is content-sniffed against the declared MIME (PRO-SEC-005). Each chunk is encrypted before it touches disk.
     */
    async appendChunk(session, evidenceId, offset, buf) {
      const r = await ctx.svc.evidenceRegistry.get(evidenceId);
      if (r.session_id !== session.id) throw conflict('Evidence belongs to another session', 'wrong_session');
      if (r.state !== 'uploading') throw conflict(`Evidence is ${r.state}`, 'not_uploading');
      if (!Buffer.isBuffer(buf) || !buf.length) throw badRequest('empty chunk');
      if (buf.length > MAX_CHUNK) throw badRequest('Chunk too large', { maxChunkBytes: MAX_CHUNK }, 'too_large');
      const received = Number(r.received_bytes);
      if (offset < received) return { accepted: true, duplicate: true, receivedBytes: received };
      if (offset > received) throw conflict('Upload gap; resume from the server offset', 'offset_mismatch', { receivedBytes: received });
      if (received + buf.length > Number(r.expected_bytes)) throw badRequest('Chunk exceeds the declared file size', null, 'too_large');
      if (offset === 0 && !ctx.svc.uploadValidation.checkSignature(r.mime, buf)) throw badRequest(`File content does not match declared type ${r.mime}`, null, 'mime_mismatch');
      const dek = ctx.svc.evidenceCrypto.unwrapDek(r.wrapped_dek, r.enc_key_id);
      ctx.svc.evidenceCrypto.writeChunk(dek, r.session_id, r.id, offset, buf);
      const u = await ctx.db.query("UPDATE proctoring_evidence SET received_bytes=$1 WHERE id=$2 AND received_bytes=$3 AND state='uploading'", [received + buf.length, r.id, received]);
      if (!u.rowCount) throw conflict('Concurrent upload detected; re-check status', 'offset_mismatch');
      return { accepted: true, duplicate: false, receivedBytes: received + buf.length };
    },

    /** Completes the upload: size check, whole-file hash from decrypted chunks, declared hash comparison, then seal. */
    async seal(session, evidenceId) {
      const r = await ctx.svc.evidenceRegistry.get(evidenceId);
      if (r.session_id !== session.id) throw conflict('Evidence belongs to another session', 'wrong_session');
      if (r.state === 'sealed') return { sealed: true, sha256: r.sha256, sizeBytes: Number(r.size_bytes), duplicate: true };
      if (r.state !== 'uploading') throw conflict(`Evidence is ${r.state}`, 'not_uploading');
      if (Number(r.received_bytes) !== Number(r.expected_bytes)) throw conflict('Upload incomplete', 'incomplete', { receivedBytes: Number(r.received_bytes), expectedBytes: Number(r.expected_bytes) });
      const dek = ctx.svc.evidenceCrypto.unwrapDek(r.wrapped_dek, r.enc_key_id);
      const h = crypto.createHash('sha256');
      let size = 0;
      let pos = 0;
      for (const c of ctx.svc.evidenceCrypto.listChunks(r.session_id, r.id)) {
        if (c.offset !== pos) throw conflict('Stored chunks are not contiguous', 'chunk_gap');
        const p = ctx.svc.evidenceCrypto.readChunk(dek, r.id, c);
        h.update(p); size += p.length; pos += p.length;
      }
      const sha = h.digest('hex');
      if (r.declared_sha256 && r.declared_sha256 !== sha) throw badRequest('SHA-256 does not match the value declared at upload start', { computed: sha }, 'hash_mismatch');
      await ctx.db.tx(async () => {
  await ctx.db.query("UPDATE proctoring_evidence SET state='sealed', sha256=$1, size_bytes=$2 WHERE id=$3 AND state='uploading'", [sha, size, r.id]);
        await ctx.svc.b5EventOutbox?.publish({ type: 'evidence.sealed', producer: 'proctor-api', partitionKey: `session:${r.session_id}`, payload: { evidenceId: r.id, sessionId: r.session_id, kind: r.kind } });
      });
      const ev = await ctx.record(r.session_id, { type: 'evidence_sealed', payload: { evidenceId: r.id, kind: r.kind, sha256: sha, sizeBytes: size } });
      await ctx.db.query('UPDATE proctoring_evidence SET event_id=COALESCE(event_id,$1) WHERE id=$2', [ev.id, r.id]);
      // A sealed, hash-verified item is server-side proof that data from that source really arrived.
      const streamKind = { snapshot: 'primary_cam', audio: 'mic', screen: 'screen' }[r.kind];
      if (streamKind) await ctx.svc.streams.touch(r.session_id, streamKind, size);
      await ctx.svc.b6Quarantine?.screenSealed(r.id).catch((e) => ctx.log.error?.('quarantine screening failed', e?.message));
      return { sealed: true, sha256: sha, sizeBytes: size, duplicate: false };
    },
  }),
);
