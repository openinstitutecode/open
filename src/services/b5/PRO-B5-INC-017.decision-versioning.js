import { defineService } from '../../kernel/define.js';
import { notFound } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';
import { loadIncident } from '../../kernel/loaders.js';
import { clean } from './_util.js';

export default defineService(
  { code: 'PRO-B5-INC-017', key: 'b5DecisionVersions', name: 'Decision Versioning', status: 'built' },
  (ctx) => ({
    /** Called by the decision service after every decision. Versions are append-only; version N+1 records which version it supersedes and (after a reopening) why. */
    async record(incidentId, { finding, consequence, rationale, decidedBy }) {
      const prev = (await ctx.db.query('SELECT id, version FROM b5_decisions WHERE incident_id=$1 ORDER BY version DESC LIMIT 1', [incidentId])).rows[0];
      const reopen = prev ? (await ctx.db.query('SELECT reason FROM b5_case_reopenings WHERE incident_id=$1 ORDER BY at DESC LIMIT 1', [incidentId])).rows[0] : null; const id = uuid();
      await ctx.db.query('INSERT INTO b5_decisions (id,incident_id,version,finding,consequence,rationale,decided_by,supersedes,change_reason,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [id, incidentId, prev ? Number(prev.version) + 1 : 1, finding || null, consequence || 'none', clean(rationale, 1000), decidedBy, prev?.id || null, reopen ? clean(reopen.reason, 300) : null, iso(ctx.clock.now())]);
      return { id, version: prev ? Number(prev.version) + 1 : 1 };
    },
    async list(principal, incidentId) {
      await loadIncident(ctx, incidentId, principal.inst);
      const rows = (await ctx.db.query('SELECT version, finding, consequence, rationale, decided_by, supersedes, change_reason, created_at FROM b5_decisions WHERE incident_id=$1 ORDER BY version', [incidentId])).rows;
      if (!rows.length) throw notFound('no decision recorded for this case'); return { incidentId, current: rows[rows.length - 1].version, versions: rows };
    },
  }),
);
