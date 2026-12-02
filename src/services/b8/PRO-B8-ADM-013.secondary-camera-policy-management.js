import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-013', key: 'b8AdmSecondaryPolicy', name: "Secondary-Camera Policy Management", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** The effective secondaryCamera settings for every exam, with combinations that contradict each other or that collect more than the baseline. */
    async matrix(p) {
      need(ctx, p, 'policy.view', 'admin.console'); const exams = await rows(ctx, 'SELECT exam_id,title,opens_at FROM portal_exams WHERE institution_id=$1 ORDER BY opens_at DESC LIMIT 100', [p.inst]); const items = [];
      for (const e of exams) { let s = {}; try { const r = await ctx.svc.policyInheritance.resolve({ institutionId: p.inst, examId: e.exam_id, studentRef: '__none__' }); s = (r.settings || r.effective || r)['secondaryCamera'] || {}; } catch { s = {}; } const issues = []; if (s.requirePlacementPreview && (s.mode || 'off') === 'off') issues.push('Placement preview required but the secondary camera is off'); if (s.view && (s.mode || 'off') === 'off') issues.push('Live view of a camera that is off'); const n = Number((await one(ctx, "SELECT COUNT(*) AS n FROM proctoring_devices d JOIN proctoring_sessions x ON x.id=d.session_id WHERE d.role='secondary_camera' AND x.exam_id=$1", [e.exam_id])).n); if (n && (s.mode || 'off') === 'off') issues.push(`${n} secondary device(s) paired although the mode is off`); items.push({ examId: e.exam_id, title: e.title, settings: s, issues }); }
      const base = await one(ctx, "SELECT settings FROM proctoring_policies WHERE institution_id=$1 AND scope_level='institution' LIMIT 1", [p.inst]); const bs = (pj(base?.settings, {}) || {})['secondaryCamera'] || {}; for (const i of items) if ((i.settings.mode || 'off') !== 'off' && (bs.mode || 'off') === 'off') i.issues.push('Collects more than the institution baseline'); return { baseline: bs, items, withIssues: items.filter((i) => i.issues.length).length, modes: items.reduce((m, i) => ({ ...m, [i.settings.mode || 'off']: (m[i.settings.mode || 'off'] || 0) + 1 }), {}) };
    },
  }),
);
