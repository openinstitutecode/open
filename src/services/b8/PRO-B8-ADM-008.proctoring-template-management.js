import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-008', key: 'b8AdmTemplates', name: "Proctoring Template Management", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** Templates with a validity check and a diff against the institution baseline, so a template that would switch on more monitoring than the baseline is visible before use. */
    async list(p) {
      need(ctx, p, 'policy.edit', 'policy.view'); const ts = await rows(ctx, 'SELECT id,name,description,settings,version FROM policy_templates WHERE institution_id=$1 AND retired_at IS NULL ORDER BY name', [p.inst]); const base = await one(ctx, "SELECT settings FROM proctoring_policies WHERE institution_id=$1 AND scope_level='institution' LIMIT 1", [p.inst]); const bs = pj(base?.settings, {}) || {};
      return ts.map((t) => { const s = pj(t.settings, {}) || {}; const valid = !ctx.svc.featureToggles.validate(s, { partial: true }).some((q) => q.severity === 'error'); const more = []; for (const k of ['webcam', 'secondaryCamera', 'audio', 'screen']) { const m = s[k]?.mode; const b = bs[k]?.mode || 'off'; if (m && m !== 'off' && b === 'off') more.push(`${k} on where the baseline has it off`); } return { id: t.id, name: t.name, description: t.description, version: Number(t.version), retired: false, valid, moreMonitoringThanBaseline: more }; });
    },
    async lint(p, templateId) { const l = await this.list(p); const t = l.find((x) => x.id === templateId); if (!t) throw notFound('No such template'); return { ...t, ok: t.valid && !t.retired }; },
    async apply(p, templateId, { examId, changeNote }) { const t = await this.lint(p, templateId); if (!t.ok) throw conflict('This template cannot be applied', 'template_not_usable', t); if (t.moreMonitoringThanBaseline.length && String(changeNote || '').trim().length < 15) throw badRequest('This template adds monitoring; explain why (at least 15 characters)', null, 'justification_required'); return ctx.svc.examTemplates.apply(p, templateId, { examId, changeNote }); },
  }),
);
