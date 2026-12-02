import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';
import { auditAs, need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-EVD-014', key: 'b6EvidenceKeyRotation', name: 'Verified Evidence Key Rotation', status: 'built' },
  (ctx) => ({
    /** Items still wrapped under a key other than the active one. */
    async pending() { return Number((await ctx.db.query("SELECT COUNT(*) AS n FROM proctoring_evidence WHERE state IN ('uploading','sealed') AND enc_key_id <> $1", [ctx.config.activeKey])).rows[0].n); },
    /** Re-wraps in resumable batches; each new wrapping is checked by unwrapping it and decrypting the first stored chunk BEFORE the row is changed, so a rotation can never strand evidence. */
    async rotate(principal, { batch = 200 } = {}) {
      need(ctx, principal, 'security.manage'); if (!Number.isInteger(batch) || batch < 1 || batch > 2000) throw badRequest('batch must be 1-2000');
      const running = (await ctx.db.query("SELECT id FROM b6_evidence_key_rotations WHERE status='running'")).rows[0]; if (running) throw conflict('a rotation is already running', 'rotation_running');
      const id = uuid(); const total = await this.pending(); const from = ctx.config.activeKey; await ctx.db.query("INSERT INTO b6_evidence_key_rotations (id,from_key,to_key,total,done,failed,status,actor,started_at) VALUES ($1,$2,$3,$4,0,0,'running',$5,$6)", [id, '(mixed)', ctx.config.activeKey, total, principal.userRef, iso(ctx.clock.now())]);
      let done = 0; let failed = 0; const problems = [];
      const rows = (await ctx.db.query("SELECT id, session_id, enc_key_id, wrapped_dek FROM proctoring_evidence WHERE state IN ('uploading','sealed') AND enc_key_id <> $1 LIMIT $2", [ctx.config.activeKey, batch])).rows;
      for (const r of rows) {
        try {
          const dek = ctx.svc.evidenceCrypto.unwrapDek(r.wrapped_dek, r.enc_key_id); const wrapped = ctx.svc.evidenceCrypto.wrapDek(dek, ctx.config.activeKey);
          const back = ctx.svc.evidenceCrypto.unwrapDek(wrapped, ctx.config.activeKey); if (!crypto.timingSafeEqual(back, dek)) throw new Error('re-wrapped key does not round-trip');
          const chunks = ctx.svc.evidenceCrypto.listChunks(r.session_id, r.id); if (chunks.length) ctx.svc.evidenceCrypto.readChunk(back, r.id, chunks[0]);
          await ctx.db.query('UPDATE proctoring_evidence SET wrapped_dek=$1, enc_key_id=$2 WHERE id=$3 AND enc_key_id=$4', [wrapped, ctx.config.activeKey, r.id, r.enc_key_id]); done++;
        } catch (e) { failed++; problems.push({ evidenceId: r.id, error: String(e.message).slice(0, 120) }); }
      }
      const remaining = await this.pending(); const status = remaining === 0 ? 'completed' : 'partial';
      await ctx.db.query('UPDATE b6_evidence_key_rotations SET done=$1, failed=$2, status=$3, finished_at=$4 WHERE id=$5', [done, failed, status, iso(ctx.clock.now()), id]);
      await auditAs(ctx, principal, 'evidence_keys.rotate', 'config', 'evidence-keys', { id, done, failed, remaining }); return { id, activeKey: ctx.config.activeKey, rewrapped: done, failed, remaining, oldKeysStillNeeded: remaining > 0 || failed > 0, problems: problems.slice(0, 20) };
    },
    async history() { return (await ctx.db.query('SELECT id, total, done, failed, status, actor, started_at, finished_at FROM b6_evidence_key_rotations ORDER BY started_at DESC LIMIT 50')).rows; },
  }),
);
