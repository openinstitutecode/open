import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';

const ROLLBACK = Symbol('rollback');

export default defineService(
  { code: 'PRO-ADM-001', key: 'policyEditor', name: 'Proctoring Policy Editor (back end)', status: 'built', },
  (ctx) => ({
    async preview(principal, { level, scopeRef, settings, examId = null, studentRef = '__none__' }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'policy.edit')) throw forbidden('policy.edit required');
      const target = examId || (level === 'exam' ? scopeRef : null);
      const before = await ctx.svc.policyInheritance.resolve({ institutionId: principal.inst, examId: target, studentRef });
      let after = null, saveError = null;
      try {
        await ctx.db.tx(async () => {
          try { await ctx.svc.configManagement.upsert(principal, { level, scopeRef, settings, changeNote: 'dry run (rolled back)' }); } catch (e) { saveError = { code: e.code || 'error', message: e.message }; }
          if (!saveError) after = await ctx.svc.policyInheritance.resolve({ institutionId: principal.inst, examId: target, studentRef });
          throw ROLLBACK;
        });
      } catch (e) { if (e !== ROLLBACK) throw e; }
      if (saveError) return { wouldSave: false, saveError };
      const problems = ctx.svc.featureToggles.validate(after.settings);
      let pia = { ok: true };
      try { pia = await ctx.svc.pia.gate(principal.inst, target, after.settings); } catch (e) { pia = { ok: false, reason: e.message, missing: e.details?.missing }; }
      const changes = ctx.svc.configComparison.annotate(ctx.svc.configComparison.diff(before.settings, after.settings));
      return { wouldSave: true, changes, looser: changes.filter((c) => c.direction === 'b_less_strict'), problems, piaGate: pia, rejectedOverrides: after.rejected || [], effective: after.settings };
    },
  }),
);
