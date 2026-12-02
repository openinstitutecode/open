import { defineService } from '../../kernel/define.js';
import { AppError } from '../../kernel/errors.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B5-API-009', key: 'b5UploadLimits', name: 'Upload Request Limits', status: 'built' },
  (ctx) => ({
    /** Enforced on every evidence chunk: binary content type only, a ceiling on chunks and total bytes per evidence item (before any decryption or disk work). */
    async check({ evidenceId, bytes, contentType }) {
      const ct = String(contentType || 'application/octet-stream').split(';')[0].trim().toLowerCase();
      if (ct !== 'application/octet-stream') throw new AppError(415, 'unsupported_media_type', 'Evidence chunks must be sent as application/octet-stream');
      if (!Number.isInteger(bytes) || bytes <= 0) throw new AppError(400, 'empty_chunk', 'Empty upload chunk');
      const L = ctx.config.b5; const now = iso(ctx.clock.now());
      const cur = (await ctx.db.query('SELECT chunks, bytes FROM b5_upload_usage WHERE evidence_id=$1', [evidenceId])).rows[0];
      const chunks = Number(cur?.chunks || 0) + 1; const total = Number(cur?.bytes || 0) + bytes;
      if (chunks > L.uploadMaxChunks) throw new AppError(413, 'too_many_chunks', `At most ${L.uploadMaxChunks} chunks per evidence item`);
      if (total > L.uploadMaxBytes) throw new AppError(413, 'upload_too_large', 'Evidence item exceeds the maximum total size');
      if (cur) await ctx.db.query('UPDATE b5_upload_usage SET chunks=$1, bytes=$2, updated_at=$3 WHERE evidence_id=$4', [chunks, total, now, evidenceId]);
      else await ctx.db.query('INSERT INTO b5_upload_usage (evidence_id, chunks, bytes, updated_at) VALUES ($1,$2,$3,$4)', [evidenceId, chunks, total, now]);
      return { chunks, bytes: total };
    },
  }),
);
