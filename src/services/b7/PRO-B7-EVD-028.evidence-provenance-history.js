import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest, notFound } from '../../kernel/errors.js';
import { one, rows, nowIso } from './_util.js';
import { j } from '../../kernel/util.js';

export const STEPS = ['captured', 'uploaded', 'sealed', 'scanned', 'viewed', 'exported', 'restored', 'held', 'released_hold', 'deleted'];
const h = (prev, seq, step, actor, detail, at) => crypto.createHash('sha256').update(`${prev}|${seq}|${step}|${actor}|${JSON.stringify(detail)}|${at}`).digest('hex');

export default defineService(
  { code: 'PRO-B7-EVD-028', key: 'b7Provenance', name: 'Evidence Provenance History', status: 'built' },
  (ctx) => ({
    /** Appends one step to the item's hash chain: each entry commits to the one before it, so an edit or deletion in the middle is detectable. */
    async append(evidenceId, step, actor, detail = {}) {
      if (!STEPS.includes(step)) throw badRequest(`step must be one of ${STEPS.join(', ')}`); if (!(await one(ctx, 'SELECT id FROM proctoring_evidence WHERE id=$1', [evidenceId]))) throw notFound('No such evidence item');
      const last = await one(ctx, 'SELECT seq,hash FROM b7_provenance WHERE evidence_id=$1 ORDER BY seq DESC LIMIT 1', [evidenceId]); const seq = last ? Number(last.seq) + 1 : 1; const prev = last ? last.hash : 'genesis'; const at = nowIso(ctx); const hash = h(prev, seq, step, actor, detail, at);
      await ctx.db.query('INSERT INTO b7_provenance (id,evidence_id,seq,step,actor,detail,prev_hash,hash,at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [`${evidenceId}:${seq}`, evidenceId, seq, step, String(actor).slice(0, 80), j(detail), prev, hash, at]); return { seq, hash };
    },
    async verify(evidenceId) { const r = await rows(ctx, 'SELECT seq,step,actor,detail,prev_hash,hash,at FROM b7_provenance WHERE evidence_id=$1 ORDER BY seq', [evidenceId]); let prev = 'genesis'; for (const [i, x] of r.entries()) { if (Number(x.seq) !== i + 1) return { ok: false, brokenAt: i + 1, reason: 'sequence gap' }; if (x.prev_hash !== prev) return { ok: false, brokenAt: Number(x.seq), reason: 'previous hash differs' }; if (h(prev, Number(x.seq), x.step, x.actor, JSON.parse(x.detail), x.at) !== x.hash) return { ok: false, brokenAt: Number(x.seq), reason: 'entry altered' }; prev = x.hash; } return { ok: true, entries: r.length, head: prev }; },
    async timeline(evidenceId) { const v = await this.verify(evidenceId); const r = await rows(ctx, 'SELECT seq,step,actor,detail,at FROM b7_provenance WHERE evidence_id=$1 ORDER BY seq', [evidenceId]); return { verified: v.ok, ...(v.ok ? {} : { problem: v }), steps: r.map((x) => ({ ...x, detail: JSON.parse(x.detail) })) }; },
    /** Builds the first steps of a history from what the evidence row already records, for items that existed before provenance tracking. */
    async backfill(evidenceId) { if ((await one(ctx, 'SELECT 1 AS x FROM b7_provenance WHERE evidence_id=$1 LIMIT 1', [evidenceId]))) return { backfilled: false, reason: 'already has history' }; const e = await one(ctx, 'SELECT * FROM proctoring_evidence WHERE id=$1', [evidenceId]); if (!e) throw notFound('No such evidence item'); await this.append(evidenceId, 'captured', 'system', { kind: e.kind, source: e.source, capturedAt: e.captured_at }); if (e.state !== 'uploading') await this.append(evidenceId, 'sealed', 'system', { sha256: e.sha256, bytes: Number(e.size_bytes) }); if (e.state === 'deleted') await this.append(evidenceId, 'deleted', 'system', { proof: e.deletion_proof }); return { backfilled: true }; },
  }),
);
