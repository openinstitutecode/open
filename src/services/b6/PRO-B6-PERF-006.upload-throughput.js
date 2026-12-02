import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { isolatedContext, recordPerf, drive } from './_scenario.js';
import { stats, need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-PERF-006', key: 'b6UploadThroughput', name: 'Evidence Upload Throughput Test', status: 'built' },
  (ctx) => ({
    /** Storage-path throughput: N candidates each upload `mbEach` MB in 256 KB chunks (encrypt, write), then the item is read back and hash-verified. The network between candidate and server is NOT part of this figure. */
    async run(principal, { candidates = 8, mbEach = 2, concurrency = 4, chunkKb = 256 } = {}) {
      need(ctx, principal, 'perf.run'); if (candidates * mbEach > 512) throw badRequest('the test is capped at 512 MB in total'); const t0 = Date.now(); const iso = await isolatedContext(); try {
        const S = iso.ctx.svc.evidenceCrypto; const km = S.newKeyMaterial(); const chunk = crypto.randomBytes(chunkKb * 1024); const chunks = Math.ceil((mbEach * 1048576) / chunk.length); const total = chunks * chunk.length;
        const write = await drive(candidates, concurrency, async (i) => { for (let c = 0; c < chunks; c++) S.writeChunk(km.dek, `s${i}`, `e${i}`, c * chunk.length, chunk); });
        const verify = await drive(candidates, concurrency, async (i) => { const b = S.readAll(km.dek, `s${i}`, `e${i}`, total); if (b.length !== total) throw new Error('short read'); });
        const mb = (candidates * total) / 1048576; const results = { candidates, mbPerCandidate: total / 1048576, totalMb: mb, write: { wallMs: write.wallMs, mbPerSec: Math.round((mb / (write.wallMs / 1000)) * 10) / 10, perCandidateMs: stats(write.lat), errors: write.errors }, readVerify: { wallMs: verify.wallMs, mbPerSec: Math.round((mb / (verify.wallMs / 1000)) * 10) / 10, errors: verify.errors }, excludes: 'network transfer and HTTP handling' };
        const id = await recordPerf(ctx, { kind: 'upload_throughput', params: { candidates, mbEach, concurrency, chunkKb }, results, ok: write.errors + verify.errors === 0, durationMs: Date.now() - t0, runBy: principal.userRef }); return { id, ...results };
      } finally { await iso.close(); }
    },
  }),
);
