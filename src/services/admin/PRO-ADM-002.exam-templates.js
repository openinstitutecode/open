import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { iso, j, ms, pj, uuid } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-ADM-002', key: 'examTemplates', name: 'Examination Templates', status: 'built', },
  (ctx) => ({
    async save(principal, { name, description = '', settings }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'policy.edit')) throw forbidden('policy.edit required');
      if (typeof name !== 'string' || name.trim().length < 3 || name.length > 80) throw badRequest('name must be 3-80 characters');
      if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw badRequest('settings object required');
      const errors = ctx.svc.featureToggles.validate(settings, { partial: true }).filter((p) => p.severity === 'error');
      if (errors.length) throw badRequest('Template settings are invalid', errors, 'template_invalid');
      const cur = (await ctx.db.query('SELECT id, version FROM policy_templates WHERE institution_id=$1 AND name=$2', [principal.inst, name.trim()])).rows[0];
      let id, version = 1;
      if (cur) { id = cur.id; version = Number(cur.version) + 1; await ctx.db.query('UPDATE policy_templates SET settings=$1, description=$2, version=$3, retired_at=NULL WHERE id=$4', [j(settings), description, version, id]); }
      else { id = uuid(); await ctx.db.query('INSERT INTO policy_templates (id, institution_id, name, description, settings, version, created_by, created_at) VALUES ($1,$2,$3,$4,$5,1,$6,$7)', [id, principal.inst, name.trim(), description, j(settings), principal.userRef, ctx.nowIso()]); }
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'template.save', targetType: 'policy_template', targetId: id, details: { name, version } });
      return { id, name: name.trim(), version };
    },
    async list(principal) {
      return (await ctx.db.query('SELECT id, name, description, version, created_by, retired_at FROM policy_templates WHERE institution_id=$1 AND retired_at IS NULL ORDER BY name', [principal.inst])).rows.map((r) => ({ id: r.id, name: r.name, description: r.description, version: Number(r.version), createdBy: r.created_by }));
    },
    async apply(principal, templateId, { examId, changeNote }) {
      const t = (await ctx.db.query('SELECT * FROM policy_templates WHERE id=$1 AND institution_id=$2 AND retired_at IS NULL', [templateId, principal.inst])).rows[0];
      if (!t) throw notFound('template not found');
      if (typeof examId !== 'string' || !examId) throw badRequest('examId required');
      const r = await ctx.svc.configManagement.upsert(principal, { level: 'exam', scopeRef: examId, settings: pj(t.settings), changeNote: changeNote || `Applied template "${t.name}" v${t.version}` });
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'template.apply', targetType: 'exam', targetId: examId, details: { template: t.name, version: Number(t.version) } });
      return { applied: t.name, version: Number(t.version), result: r };
    },
    async retire(principal, templateId) {
      if (!ctx.svc.rbac.hasPermission(principal, 'policy.edit')) throw forbidden('policy.edit required');
      const r = await ctx.db.query('UPDATE policy_templates SET retired_at=$1 WHERE id=$2 AND institution_id=$3 AND retired_at IS NULL', [ctx.nowIso(), templateId, principal.inst]);
      if (!r.rowCount) throw conflict('template not found or already retired');
      return { retired: true };
    },
  }),
);
