import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { iso } from '../../kernel/util.js';
import { auditAs, clean, need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-DEP-015', key: 'b6Rto', name: 'Recovery-Time Objective', status: 'built' },
  (ctx) => ({
    async current() { const r = (await ctx.db.query("SELECT * FROM b6_objectives WHERE kind='rto' ORDER BY version DESC LIMIT 1")).rows[0]; return r ? { version: Number(r.version), minutes: Number(r.minutes), scope: r.scope, rationale: r.rationale, setBy: r.set_by, setAt: r.set_at } : null; },
    async define(principal, { minutes, scope = 'full-service', rationale }) {
      need(ctx, principal, 'recovery.manage'); if (!Number.isInteger(minutes) || minutes < 5 || minutes > 10080) throw badRequest('minutes must be 5-10080'); if (!rationale || String(rationale).trim().length < 20) throw badRequest('state the reason for this objective (at least 20 characters)');
      const v = ((await ctx.db.query("SELECT MAX(version) AS v FROM b6_objectives WHERE kind='rto'")).rows[0].v || 0) + 1; await ctx.db.query("INSERT INTO b6_objectives (kind,version,minutes,scope,rationale,set_by,set_at) VALUES ('rto',$1,$2,$3,$4,$5,$6)", [v, minutes, clean(scope, 60), clean(rationale, 300), principal.userRef, iso(ctx.clock.now())]); await auditAs(ctx, principal, 'rto.define', 'objective', 'rto', { minutes, version: v }); return { version: v, minutes };
    },
    /** The objective is only credible if a drill has shown it can be met: the newest passed drill's measured time against the objective. */
    async compliance() {
      const o = await this.current(); if (!o) return { defined: false }; const d = (await ctx.db.query("SELECT kind, measured_rto_min, ended_at FROM b6_drills WHERE outcome='passed' AND measured_rto_min IS NOT NULL ORDER BY ended_at DESC LIMIT 1")).rows[0];
      return { defined: true, objectiveMinutes: o.minutes, lastPassedDrill: d ? { kind: d.kind, measuredMinutes: Number(d.measured_rto_min), at: d.ended_at } : null, demonstrated: !!d && Number(d.measured_rto_min) <= o.minutes, note: d ? null : 'No passed recovery drill with a measured time exists, so the objective has not been demonstrated.' };
    },
  }),
);
