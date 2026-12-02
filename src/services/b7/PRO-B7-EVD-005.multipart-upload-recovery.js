import { defineService } from '../../kernel/define.js';
import { notFound, conflict } from '../../kernel/errors.js';
import { need, one, rows, nowIso } from './_util.js';
import { iso } from '../../kernel/util.js';

const OVERHEAD = 28; // 12-byte IV + 16-byte GCM tag per stored chunk (evidence crypto store)

export default defineService(
  { code: 'PRO-B7-EVD-005', key: 'b7UploadRecovery', name: 'Multipart Upload Recovery', status: 'built' },
  (ctx) => ({
    /** What is really on disk for an unfinished upload: each stored chunk's offset and plaintext length (file size minus the per-chunk IV and tag), the contiguous prefix, gaps, overlaps and the byte count the database believes. */
    inspectChunks(sessionId, evidenceId) {
      const chunks = ctx.svc.evidenceCrypto.listChunks(sessionId, evidenceId).map((c) => ({ offset: c.offset, length: Math.max(0, ctx.svc.b7StorageProviders.sizeOfFile(c.file) - OVERHEAD) })); let pos = 0; const gaps = [], overlaps = [];
      for (const c of chunks) { if (c.offset > pos) gaps.push({ from: pos, to: c.offset }); else if (c.offset < pos) overlaps.push({ offset: c.offset, expected: pos }); pos = Math.max(pos, c.offset + c.length); }
      let contiguous = 0; for (const c of chunks) { if (c.offset !== contiguous) break; contiguous += c.length; } return { chunks: chunks.length, contiguousBytes: contiguous, highestEnd: pos, gaps, overlaps };
    },
    /** Recovery plan for one upload: resume from the contiguous offset (the client re-sends what follows), repair the database counter when it disagrees with disk, or restart when disk holds out-of-order data. */
    async plan(principal, evidenceId) {
      need(ctx, principal, 'evidence.admin'); const r = await one(ctx, 'SELECT id,session_id,state,expected_bytes,received_bytes FROM proctoring_evidence WHERE id=$1', [evidenceId]); if (!r) throw notFound('No such evidence item'); if (r.state !== 'uploading') return { evidenceId, state: r.state, action: 'none', reason: 'not_uploading' };
      const d = this.inspectChunks(r.session_id, r.id); const db = Number(r.received_bytes); const mismatch = db !== d.contiguousBytes; let action = 'resume';
      if (d.overlaps.length || (d.gaps.length && d.highestEnd > d.contiguousBytes + 0 && d.gaps.some((g) => g.from < d.contiguousBytes))) action = 'restart'; else if (mismatch) action = 'repair_counter'; else if (d.contiguousBytes >= Number(r.expected_bytes)) action = 'ready_to_seal';
      return { evidenceId, state: r.state, expectedBytes: Number(r.expected_bytes), databaseBytes: db, ...d, mismatch, action, resumeFromOffset: d.contiguousBytes };
    },
    /** Applies the counter repair: sets received_bytes to what is contiguous on disk (never beyond it) and audits it. Other actions are for the client/operator. */
    async repair(principal, evidenceId) {
      const p = await this.plan(principal, evidenceId); if (p.action !== 'repair_counter') throw conflict(`nothing to repair (${p.action})`, 'no_repair_needed'); await ctx.db.query("UPDATE proctoring_evidence SET received_bytes=$1 WHERE id=$2 AND state='uploading'", [p.contiguousBytes, evidenceId]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'evidence.upload_counter_repaired', targetType: 'evidence', targetId: evidenceId, details: { from: p.databaseBytes, to: p.contiguousBytes } }); return { repaired: true, receivedBytes: p.contiguousBytes };
    },
    /** All unfinished uploads older than the threshold with their plan, for the operator console. */
    async stale(principal, { olderThanMs = 1800000, limit = 50 } = {}) { need(ctx, principal, 'evidence.admin'); const r = await rows(ctx, "SELECT id FROM proctoring_evidence WHERE state='uploading' AND created_at < $1 ORDER BY created_at LIMIT $2", [iso(ctx.clock.now() - olderThanMs), Math.min(200, limit)]); const out = []; for (const x of r) out.push(await this.plan(principal, x.id)); return { count: out.length, uploads: out, at: nowIso(ctx) }; },
  }),
);
