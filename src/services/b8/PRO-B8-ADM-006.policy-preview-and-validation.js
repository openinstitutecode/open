import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-006', key: 'b8AdmPolicyPreview', name: "Policy Preview and Validation", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** Shows what a draft would mean for a real exam before anyone publishes it: validation, the effective settings, and the privacy-relevant things it switches on. */
    async preview(p, { level, scopeRef, settings, examId = null }) {
      need(ctx, p, 'policy.edit', 'policy.view'); const problems = []; let eff = null; let r = null; try { r = await ctx.svc.policyEditor.preview(p, { level, scopeRef, settings, examId }); } catch (e) { problems.push({ code: e.code || 'invalid', detail: e.message }); }
      if (r && !r.wouldSave) problems.push({ code: r.saveError.code, detail: r.saveError.message, fields: r.saveError.details }); else if (r) for (const q of (r.problems || []).filter((x) => x.severity === 'error')) problems.push({ code: q.code || 'invalid', detail: q.message || q.detail || JSON.stringify(q) }); eff = r?.wouldSave ? r.effective : null;
      const s = eff || {}; const on = []; for (const [k, v] of [['webcam.mode', s.webcam?.mode], ['secondaryCamera.mode', s.secondaryCamera?.mode], ['audio.mode', s.audio?.mode], ['screen.mode', s.screen?.mode], ['ai.enabled', s.ai?.enabled]]) if (v && v !== 'off' && v !== false) on.push({ key: k, value: v });
      const pia = await one(ctx, "SELECT id,review_due_at FROM privacy_impact_assessments WHERE institution_id=$1 AND status='approved' ORDER BY approved_at DESC LIMIT 1", [p.inst]); const stale = pia && ms(pia.review_due_at) < ctx.clock.now();
      return { valid: problems.length === 0, problems, effective: eff, looser: r?.looser || [], piaGate: r?.piaGate || null, switchesOn: on, privacy: { assessmentApproved: !!pia, assessmentOverdue: !!stale, note: on.length && (!pia || stale) ? 'These settings collect personal data and need a current approved privacy impact assessment.' : null } };
    },
  }),
);
