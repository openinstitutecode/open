import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, notFound } from '../../kernel/errors.js';
import { need, one, put, nowIso } from './_util.js';
import { verifyBackup } from '../../lib/backup.js';

export default defineService(
  { code: 'PRO-B7-EVD-024', key: 'b7SelectiveRestore', name: 'Selective Evidence Restore', status: 'built' },
  (ctx) => ({
    /** Restores one evidence item from a verified backup. Refuses to bring back deleted evidence (a deletion certificate exists and must stay true), refuses to overwrite an intact item, verifies every restored chunk by decrypting, and compares the content hash with the one on record before reporting success. */
    async restore(principal, evidenceId, backupDir, { force = false } = {}) {
      need(ctx, principal, 'evidence.admin'); const r = await one(ctx, 'SELECT * FROM proctoring_evidence WHERE id=$1', [evidenceId]); if (!r) throw notFound('No such evidence item'); if (r.state === 'deleted') throw conflict('Deleted evidence cannot be restored: its deletion was certified and its key destroyed', 'evidence_deleted'); if (r.state !== 'sealed') throw conflict(`only sealed evidence can be restored (state ${r.state})`, 'not_sealed');
      const v = verifyBackup(backupDir); if (!v.ok) throw badRequest('backup failed verification', v.problems.slice(0, 3)); const rel = path.join(r.session_id, r.id); const src = path.join(backupDir, 'evidence', rel); if (!fs.existsSync(src)) { await this._log(principal, evidenceId, backupDir, 'not_in_backup', {}); throw notFound('This evidence item is not in the backup'); }
      const dst = ctx.svc.evidenceCrypto.dirFor(r.session_id, r.id); let intact = false; try { const dek0 = ctx.svc.evidenceCrypto.unwrapDek(r.wrapped_dek, r.enc_key_id); intact = crypto.createHash('sha256').update(ctx.svc.evidenceCrypto.readAll(dek0, r.session_id, r.id, Number(r.size_bytes))).digest('hex') === r.sha256; } catch { intact = false; }
      if (intact && !force) { await this._log(principal, evidenceId, backupDir, 'already_intact', {}); return { restored: false, reason: 'already_intact' }; }
      const quarantine = fs.existsSync(dst) ? `${dst}.replaced-${ctx.clock.now()}` : null; if (quarantine) fs.renameSync(dst, quarantine); fs.mkdirSync(dst, { recursive: true }); fs.cpSync(src, dst, { recursive: true });
      try { const dek = ctx.svc.evidenceCrypto.unwrapDek(r.wrapped_dek, r.enc_key_id); const bytes = ctx.svc.evidenceCrypto.readAll(dek, r.session_id, r.id, Number(r.size_bytes)); if (crypto.createHash('sha256').update(bytes).digest('hex') !== r.sha256) throw new Error('hash differs from the sealed record'); }
      catch (e) { fs.rmSync(dst, { recursive: true, force: true }); if (quarantine) fs.renameSync(quarantine, dst); await this._log(principal, evidenceId, backupDir, 'verification_failed', { error: String(e.message).slice(0, 120) }); throw conflict(`restored copy failed verification and was rolled back: ${String(e.message).slice(0, 80)}`, 'restore_verification_failed'); }
      if (quarantine) fs.rmSync(quarantine, { recursive: true, force: true }); await this._log(principal, evidenceId, backupDir, 'restored', { replaced: !!quarantine }); await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'evidence.restored', targetType: 'evidence', targetId: evidenceId, details: { replaced: !!quarantine } }); return { restored: true, replacedExisting: !!quarantine };
    },
    async _log(principal, evidenceId, source, outcome, detail) { await put(ctx, 'b7_restore_runs', { evidence_id: evidenceId, source: path.basename(source), outcome, actor: principal.userRef, detail, at: nowIso(ctx) }); },
    async history(principal, evidenceId) { need(ctx, principal, 'evidence.admin'); return (await ctx.db.query('SELECT outcome,actor,source,at FROM b7_restore_runs WHERE evidence_id=$1 ORDER BY at DESC', [evidenceId])).rows; },
  }),
);
