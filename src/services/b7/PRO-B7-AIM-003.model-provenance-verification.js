import crypto from 'node:crypto';
import fs from 'node:fs';
import { defineService } from '../../kernel/define.js';
import { notFound, badRequest } from '../../kernel/errors.js';
import { need, one } from './_util.js';

export default defineService(
  { code: 'PRO-B7-AIM-003', key: 'b7ModelProvenanceCheck', name: 'Model Provenance Verification', status: 'built' },
  (ctx) => ({
    /** Streams the artifact the operator names and compares its SHA-256 with the hash registered for that model. A model whose bytes do not match its registration must not be approved or served. */
    async verifyFile(principal, modelId, filePath) {
      need(ctx, principal, 'models.manage'); const m = await one(ctx, 'SELECT id,name,version,artifact_sha256,provenance FROM b5_models WHERE id=$1', [modelId]); if (!m) throw notFound('No such model'); if (typeof filePath !== 'string' || !filePath || filePath.includes('\0')) throw badRequest('filePath required');
      const real = fs.realpathSync(filePath); const st = fs.statSync(real); if (!st.isFile()) throw badRequest('not a file'); const h = crypto.createHash('sha256'); await new Promise((res, rej) => fs.createReadStream(real).on('data', (c) => h.update(c)).on('end', res).on('error', rej)); const actual = h.digest('hex');
      const prov = JSON.parse(m.provenance || '{}'); const missing = ['source', 'evaluationRef'].filter((k) => !prov[k]); const match = actual === m.artifact_sha256;
      return { model: `${m.name}@${m.version}`, match, expected: m.artifact_sha256, actual, bytes: st.size, provenanceComplete: missing.length === 0, missingProvenance: missing, verdict: match && !missing.length ? 'verified' : match ? 'hash_ok_provenance_incomplete' : 'hash_mismatch' };
    },
    verifyBytes(expectedSha256, bytes) { const actual = crypto.createHash('sha256').update(bytes).digest('hex'); return { match: actual === expectedSha256, actual }; },
  }),
);
