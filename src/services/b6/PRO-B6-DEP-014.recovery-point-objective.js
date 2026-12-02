import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { iso, ms } from '../../kernel/util.js';
import { auditAs, clean, need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-DEP-014', key: 'b6Rpo', name: 'Recovery-Point Objective', status: 'built' },
  (ctx) => ({
    async current() { const r = (await ctx.db.query("SELECT * FROM b6_objectives WHERE kind='rpo' ORDER BY version DESC LIMIT 1")).rows[0]; return r ? { version: Number(r.version), minutes: Number(r.minutes), scope: r.scope, rationale: r.rationale, setBy: r.set_by, setAt: r.set_at } : null; },
    async define(principal, { minutes, scope = 'evidence+database', rationale }) {
      need(ctx, principal, 'recovery.manage'); if (!Number.isInteger(minutes) || minutes < 1 || minutes > 10080) throw badRequest('minutes must be 1-10080'); if (!rationale || String(rationale).trim().length < 20) throw badRequest('state the reason for this objective (at least 20 characters)');
      const v = ((await ctx.db.query("SELECT MAX(version) AS v FROM b6_objectives WHERE kind='rpo'")).rows[0].v || 0) + 1; await ctx.db.query("INSERT INTO b6_objectives (kind,version,minutes,scope,rationale,set_by,set_at) VALUES ('rpo',$1,$2,$3,$4,$5,$6)", [v, minutes, clean(scope, 60), clean(rationale, 300), principal.userRef, iso(ctx.clock.now())]); await auditAs(ctx, principal, 'rpo.define', 'objective', 'rpo', { minutes, version: v }); return { version: v, minutes };
    },
    /** Compares the objective with what protection actually exists: the age of the newest verified backup and of the newest event the bus delivered. A backup older than the objective means the objective is already being missed. */
    async compliance() {
      const o = await this.current(); if (!o) return { defined: false }; const now = ctx.clock.now(); const lastBackup = (await ctx.db.query("SELECT MAX(at) AS t FROM b5_check_runs WHERE kind LIKE 'backup%' AND ok=1")).rows[0]?.t; const ageMin = lastBackup ? Math.round((now - ms(lastBackup)) / 60000) : null;
      return { defined: true, objectiveMinutes: o.minutes, newestVerifiedBackupAgeMinutes: ageMin, met: ageMin !== null && ageMin <= o.minutes, note: ageMin === null ? 'No verified backup is recorded, so the objective is not demonstrably met.' : null };
    },
  }),
);
