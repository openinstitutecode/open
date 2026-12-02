import { defineService } from '../../kernel/define.js';
import { forbidden, badRequest, conflict, notFound } from '../../kernel/errors.js';
import { j, iso, uuid, pj, stable, sha256 } from '../../kernel/util.js';
import { LEVELS } from './PRO-CORE-003.policy-inheritance.js';

/**
 * Only this service writes proctoring_policies. Every change is validated (PRO-CORE-004 / PRO-SEC-012),
 * versioned (immutable proctoring_policy_versions row) and audited (PRO-SEC-008 / PRO-SEC-023).
 */
export default defineService(
  { code: 'PRO-SEC-010', key: 'configManagement', name: 'Secure Configuration Management', status: 'built' },
  (ctx) => ({
    async upsert(principal, { level, scopeRef, name, settings, lockedKeys = [], approvedExceptions = [], changeNote, expectedVersion }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'policy.edit')) throw forbidden('policy.edit required');
      ctx.svc.mfa.enforce(principal);
      if (!LEVELS.includes(level)) throw badRequest(`level must be one of ${LEVELS.join(', ')}`);
      if (!scopeRef) throw badRequest('scopeRef required');
      if (!changeNote || changeNote.length < 5) throw badRequest('changeNote (min 5 chars) is required for the change history');

      // Fragments are checked for enum/range validity here; cross-key dependencies and data-minimisation
      // justifications are validated strictly on the fully resolved policy when a session is created.
      const problems = ctx.svc.featureToggles.validate(settings, { partial: true });
      const errs = problems.filter((p) => p.severity === 'error');
      if (errs.length) throw badRequest('Policy rejected by validation', errs, 'policy_invalid');

      const now = iso(ctx.clock.now());
      return ctx.db.tx(async () => {
        const cur = (await ctx.db.query('SELECT * FROM proctoring_policies WHERE institution_id = $1 AND scope_level = $2 AND scope_ref = $3', [principal.inst, level, scopeRef])).rows[0];
        if (cur && expectedVersion !== undefined && Number(cur.current_version) !== expectedVersion) {
          throw conflict('Policy changed since you loaded it', 'stale_policy', { currentVersion: Number(cur.current_version) });
        }
        const version = cur ? Number(cur.current_version) + 1 : 1;
        const id = cur ? cur.id : uuid();
        if (cur) {
          await ctx.db.query('UPDATE proctoring_policies SET name=$1, settings=$2, locked_keys=$3, approved_exceptions=$4, current_version=$5, updated_at=$6 WHERE id=$7',
            [name || cur.name, j(settings), j(lockedKeys), j(approvedExceptions), version, now, id]);
        } else {
          await ctx.db.query(
            `INSERT INTO proctoring_policies (id, institution_id, scope_level, scope_ref, name, settings, locked_keys, approved_exceptions, current_version, created_by, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)`,
            [id, principal.inst, level, scopeRef, name || `${level}:${scopeRef}`, j(settings), j(lockedKeys), j(approvedExceptions), version, principal.userRef, now]);
        }
        await ctx.db.query(
          `INSERT INTO proctoring_policy_versions (id, policy_id, version, settings, locked_keys, approved_exceptions, change_note, created_by, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [uuid(), id, version, j(settings), j(lockedKeys), j(approvedExceptions), changeNote, principal.userRef, now]);
        await ctx.svc.auditLog.record({
          actor: principal.userRef, role: principal.roles[0], action: cur ? 'policy.update' : 'policy.create', targetType: 'policy', targetId: id,
          details: { level, scopeRef, version, changeNote, settingsHash: sha256(stable(settings)), warnings: problems.filter((p) => p.severity === 'warning') },
        });
        return { id, version, warnings: problems.filter((p) => p.severity === 'warning') };
      });
    },

    async history(policyId) {
      const rows = (await ctx.db.query('SELECT version, change_note, created_by, created_at, settings FROM proctoring_policy_versions WHERE policy_id = $1 ORDER BY version', [policyId])).rows;
      if (!rows.length) throw notFound('policy not found');
      return rows.map((r) => ({ ...r, settings: pj(r.settings) }));
    },
  }),
);
