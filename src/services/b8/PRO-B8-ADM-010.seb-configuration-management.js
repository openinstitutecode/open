import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-010', key: 'b8AdmSeb', name: "SEB Configuration Management", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** Registered Safe Exam Browser keys per exam, with exams that have none flagged. Keys are shown shortened; the full value is never displayed again. */
    async overview(p, examId = null) {
      need(ctx, p, 'seb.manage'); const exams = await rows(ctx, `SELECT exam_id,title,opens_at,closes_at FROM portal_exams WHERE institution_id=$1${examId ? ' AND exam_id=$2' : ''} ORDER BY opens_at DESC LIMIT 100`, examId ? [p.inst, examId] : [p.inst]); const out = [];
      for (const e of exams) { const keys = await rows(ctx, 'SELECT id,key_kind,key_hex,label,status,created_at FROM seb_config_registry WHERE exam_id=$1 ORDER BY created_at', [e.exam_id]); const pol = await one(ctx, "SELECT settings FROM proctoring_policies WHERE institution_id=$1 AND scope_level='exam' AND scope_ref=$2", [p.inst, e.exam_id]); const requires = pj(pol?.settings, {})?.lockdown?.mode === 'seb'; const active = keys.filter((k) => k.status === 'active'); out.push({ examId: e.exam_id, title: e.title, sebRequired: requires, activeKeys: active.length, keys: keys.map((k) => ({ id: k.id, kind: k.key_kind, fingerprint: `${k.key_hex.slice(0, 6)}…${k.key_hex.slice(-4)}`, label: k.label, status: k.status })), problem: requires && !active.length ? 'SEB is required but no key is registered: nobody can start' : null }); }
      return { exams: out, problems: out.filter((x) => x.problem).length };
    },
    async revoke(p, keyId, confirmationId) { need(ctx, p, 'seb.manage'); const k = await one(ctx, 'SELECT * FROM seb_config_registry WHERE id=$1', [keyId]); if (!k) throw notFound('No such key'); await ctx.svc.b8UxConfirm.assertConfirmed(p, confirmationId, 'seb.key.revoke', keyId); await ctx.db.query("UPDATE seb_config_registry SET status='revoked' WHERE id=$1", [keyId]); await audit(ctx, p, 'seb.key.revoke', 'seb_key', keyId, { exam: k.exam_id }); return { id: keyId, status: 'revoked' }; },
  }),
);
