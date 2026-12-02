import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { need, put, rows, nowIso } from './_util.js';

export default defineService(
  { code: 'PRO-B7-EVD-025', key: 'b7DeletionPropagation', name: 'Deletion Propagation to Derived Data', status: 'built' },
  (ctx) => ({
    /** Anything made from an evidence item (a thumbnail, a transcript, an exported bundle, a reviewer clip) is registered against it with a kind and a reference (a file path under the evidence directory, or an opaque id). */
    async register(evidenceId, kind, ref) { if (!evidenceId || !kind || !ref) throw badRequest('evidenceId, kind and ref required'); await ctx.db.query('INSERT INTO b7_evidence_derivatives (id,evidence_id,kind,ref,created_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (evidence_id, kind, ref) DO NOTHING', [`dv:${evidenceId}:${kind}:${Buffer.from(String(ref)).toString('base64url').slice(0, 24)}`, evidenceId, String(kind).slice(0, 40), String(ref).slice(0, 400), nowIso(ctx)]); return { registered: true }; },
    /** After the source is deleted: removes registered derivative files (only inside the evidence directory), expires open download tickets, removes scan records, marks every derivative deleted, and reports anything that could not be removed so the deletion certificate is not trusted blindly. */
    async propagate(evidenceId) {
      const root = path.resolve(ctx.config.evidenceDir); const items = await rows(ctx, 'SELECT id,kind,ref FROM b7_evidence_derivatives WHERE evidence_id=$1 AND deleted_at IS NULL', [evidenceId]); const failed = []; let removed = 0;
      for (const d of items) { let ok = true; if (d.ref.startsWith('/') || d.ref.includes('/') || d.ref.includes('\\')) { const p = path.resolve(d.ref.startsWith('/') ? d.ref : path.join(root, d.ref)); if (!p.startsWith(root + path.sep)) { ok = false; failed.push({ id: d.id, reason: 'path outside evidence directory' }); } else { try { fs.rmSync(p, { recursive: true, force: true }); if (fs.existsSync(p)) throw new Error('still exists'); } catch (e) { ok = false; failed.push({ id: d.id, reason: String(e.message).slice(0, 80) }); } } } if (ok) { await ctx.db.query('UPDATE b7_evidence_derivatives SET deleted_at=$1 WHERE id=$2', [nowIso(ctx), d.id]); removed++; } }
      const t = await ctx.db.query('UPDATE b6_download_tickets SET expires_at=$1 WHERE evidence_id=$2 AND used_at IS NULL AND expires_at > $1', [nowIso(ctx), evidenceId]); const s = await ctx.db.query('DELETE FROM b7_scan_results WHERE evidence_id=$1', [evidenceId]);
      const r = { derivativesRemoved: removed, failed, ticketsExpired: t.rowCount, scanRecordsRemoved: s.rowCount, complete: failed.length === 0 }; if (failed.length) await ctx.svc.opsAlerts?.raise('deletion_propagation_failed', `evidence:${evidenceId}`, { evidenceId, failed: failed.length }).catch(() => {}); return r;
    },
    async outstanding(principal) { need(ctx, principal, 'evidence.admin'); return rows(ctx, "SELECT d.evidence_id,d.kind,d.ref FROM b7_evidence_derivatives d JOIN proctoring_evidence e ON e.id=d.evidence_id WHERE e.state='deleted' AND d.deleted_at IS NULL"); },
    _put: put,
  }),
);
