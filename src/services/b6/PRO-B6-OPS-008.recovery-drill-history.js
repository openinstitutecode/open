import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, notFound } from '../../kernel/errors.js';
import { iso, j, pj, uuid } from '../../kernel/util.js';
import { auditAs, clean, need } from './_util.js';

export const KINDS = ['database_restore', 'evidence_restore', 'storage_failure', 'database_outage', 'full_site', 'tabletop'];

export default defineService(
  { code: 'PRO-B6-OPS-008', key: 'b6DrillHistory', name: 'Recovery Drill History', status: 'built' },
  (ctx) => ({
    async start(principal, { kind, scenario }) { need(ctx, principal, 'recovery.manage'); if (!KINDS.includes(kind)) throw badRequest(`kind must be one of ${KINDS.join(', ')}`); const id = uuid(); await ctx.db.query("INSERT INTO b6_drills (id,kind,scenario,started_at,steps,corrective_actions,outcome,run_by) VALUES ($1,$2,$3,$4,'[]','[]','running',$5)", [id, kind, clean(scenario, 300), iso(ctx.clock.now()), principal.userRef]); await auditAs(ctx, principal, 'drill.start', 'drill', id, { kind }); return { id }; },
    async step(principal, id, { name, ok, note }) { need(ctx, principal, 'recovery.manage'); const d = (await ctx.db.query("SELECT steps FROM b6_drills WHERE id=$1 AND outcome='running'", [id])).rows[0]; if (!d) throw notFound('running drill not found'); const steps = pj(d.steps, []); steps.push({ name: clean(name, 80), ok: !!ok, note: clean(note, 200), at: iso(ctx.clock.now()) }); await ctx.db.query('UPDATE b6_drills SET steps=$1 WHERE id=$2', [j(steps), id]); return { steps: steps.length }; },
    /** Measured recovery time is the drill's own clock; the data-loss figure is supplied from the restore evidence (age of the newest restored record). Both are compared with the objectives. */
    async finish(principal, id, { rpoMinutesMeasured = null, correctiveActions = [] } = {}) {
      need(ctx, principal, 'recovery.manage'); const d = (await ctx.db.query("SELECT * FROM b6_drills WHERE id=$1 AND outcome='running'", [id])).rows[0]; if (!d) throw notFound('running drill not found'); const steps = pj(d.steps, []); if (!steps.length) throw conflict('record at least one step before finishing', 'no_steps');
      const now = ctx.clock.now(); const rto = Math.round(((now - Date.parse(d.started_at)) / 60000) * 10) / 10; const failed = steps.filter((s) => !s.ok); const outcome = !failed.length ? 'passed' : failed.length === steps.length ? 'failed' : 'partial';
      const obj = { rpo: await ctx.svc.b6Rpo?.current(), rto: await ctx.svc.b6Rto?.current() }; const breaches = []; if (obj?.rto && rto > obj.rto.minutes) breaches.push(`measured recovery ${rto} min exceeds the ${obj.rto.minutes} min objective`); if (obj?.rpo && rpoMinutesMeasured !== null && rpoMinutesMeasured > obj.rpo.minutes) breaches.push(`measured data loss ${rpoMinutesMeasured} min exceeds the ${obj.rpo.minutes} min objective`);
      const actions = [...(Array.isArray(correctiveActions) ? correctiveActions.map((a) => clean(a, 200)) : []), ...failed.map((s) => `fix failed step: ${s.name}`), ...breaches.map((b) => `objective breach: ${b}`)];
      await ctx.db.query('UPDATE b6_drills SET outcome=$1, ended_at=$2, measured_rto_min=$3, measured_rpo_min=$4, corrective_actions=$5 WHERE id=$6', [outcome, iso(now), rto, rpoMinutesMeasured, j(actions), id]); await auditAs(ctx, principal, 'drill.finish', 'drill', id, { outcome, rto }); return { id, outcome, measuredRtoMin: rto, measuredRpoMin: rpoMinutesMeasured, breaches, correctiveActions: actions };
    },
    async history({ kind, limit = 50 } = {}) { return (await ctx.db.query(kind ? 'SELECT * FROM b6_drills WHERE kind=$1 ORDER BY started_at DESC LIMIT $2' : 'SELECT * FROM b6_drills ORDER BY started_at DESC LIMIT $1', kind ? [kind, limit] : [limit])).rows.map((r) => ({ ...r, steps: pj(r.steps, []), corrective_actions: pj(r.corrective_actions, []) })); },
    /** A drill programme that stopped is itself a finding: no passed drill of a kind within `maxAgeDays`. */
    async overdue(maxAgeDays = 180) { const since = iso(ctx.clock.now() - maxAgeDays * 86400000); const out = []; for (const k of KINDS.filter((x) => x !== 'tabletop')) { const r = (await ctx.db.query("SELECT 1 AS x FROM b6_drills WHERE kind=$1 AND outcome='passed' AND ended_at >= $2 LIMIT 1", [k, since])).rows[0]; if (!r) out.push(k); } return { maxAgeDays, kindsWithoutRecentPass: out }; },
  }),
);
