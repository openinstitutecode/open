import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import fs from 'node:fs';
import path from 'node:path';

export default defineService(
  { code: 'PRO-B8-EVD-022', key: 'b8OrphanReconciler', name: "Orphaned-Object Reconciliation", status: 'built', limitations: "Detection, grace period, dry-run default, move and move-back are tested on a real temporary evidence directory. Object storage (S3-style) backends are not covered; this works on the local evidence directory only." },
  (ctx) => ({

    /** Evidence folders on disk that no database row points to. Nothing is deleted: orphans older than a grace period are moved to a holding folder, and can be moved back. */
    async plan(p, { graceHours = 24 } = {}) {
      need(ctx, p, 'evidence.admin', 'ops.manage'); const c = await ctx.svc.storageReconciliation.check(); const now = Date.now(); /* file times are wall-clock */ const items = c.orphans.map((o) => { const dir = path.join(ctx.config.evidenceDir, o.sessionId, o.evidenceId); let ageH = null, bytes = 0; try { ageH = (now - fs.statSync(dir).mtimeMs) / HOUR; for (const f of fs.readdirSync(dir)) bytes += fs.statSync(path.join(dir, f)).size; } catch { /* vanished */ } return { ...o, ageHours: ageH === null ? null : round(ageH, 1), bytes, eligible: ageH !== null && ageH >= graceHours }; }); return { missingFromDisk: c.missing, orphans: items, eligible: items.filter((i) => i.eligible).length, graceHours };
    },
    async quarantine(p, { graceHours = 24, dryRun = true } = {}) {
      need(ctx, p, 'evidence.admin'); const pl = await this.plan(p, { graceHours }); const holding = path.join(path.dirname(ctx.config.evidenceDir), 'orphans'); const moved = [];
      for (const o of pl.orphans.filter((x) => x.eligible)) { if (await one(ctx, 'SELECT 1 AS x FROM proctoring_evidence WHERE id=$1', [o.evidenceId])) continue; const from = path.join(ctx.config.evidenceDir, o.sessionId, o.evidenceId); const to = path.join(holding, `${o.sessionId}__${o.evidenceId}`); if (!dryRun) { fs.mkdirSync(holding, { recursive: true, mode: 0o700 }); fs.renameSync(from, to); await put(ctx, 'b8_orphan_actions', { storage_key: `${o.sessionId}/${o.evidenceId}`, action: 'quarantined', size_bytes: o.bytes, actor: p.userRef, at: nowIso(ctx) }); } moved.push({ sessionId: o.sessionId, evidenceId: o.evidenceId, bytes: o.bytes }); }
      if (!dryRun) await audit(ctx, p, 'evidence.orphans.quarantine', 'storage', 'orphans', { count: moved.length }); return { dryRun, wouldMoveOrMoved: moved, holding };
    },
    async restore(p, sessionId, evidenceId) { need(ctx, p, 'evidence.admin'); if (!/^[\w-]+$/.test(sessionId) || !/^[\w-]+$/.test(evidenceId)) throw badRequest('invalid id'); const holding = path.join(path.dirname(ctx.config.evidenceDir), 'orphans', `${sessionId}__${evidenceId}`); if (!fs.existsSync(holding)) throw notFound('Nothing held for that object'); const to = path.join(ctx.config.evidenceDir, sessionId, evidenceId); if (fs.existsSync(to)) throw conflict('The original location is occupied', 'occupied'); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(holding, to); await put(ctx, 'b8_orphan_actions', { storage_key: `${sessionId}/${evidenceId}`, action: 'restored', size_bytes: null, actor: p.userRef, at: nowIso(ctx) }); return { restored: true }; },
  }),
);
