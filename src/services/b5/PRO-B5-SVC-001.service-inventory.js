import fs from 'node:fs';
import { defineService } from '../../kernel/define.js';
import { iso, j, pj } from '../../kernel/util.js';
import { UNITS } from '../../lib/service-manifest.js';

const releaseVersion = () => { try { return JSON.parse(fs.readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')).version; } catch { return 'unknown'; } };

export default defineService(
  { code: 'PRO-B5-SVC-001', key: 'b5Inventory', name: 'Service Inventory Registry', status: 'built' },
  (ctx) => ({
    releaseVersion,
    /** Upserts every declared unit; an owner/escalation set by an administrator (SVC-016) is never overwritten by the manifest. */
    async sync(actor = 'system') {
      const now = iso(ctx.clock.now());
      for (const u of UNITS) {
        const ex = (await ctx.db.query('SELECT owner, escalation FROM b5_service_inventory WHERE id=$1', [u.id])).rows[0];
        const deps = { mandatory: u.mandatory, optional: u.optional };
        if (ex) await ctx.db.query('UPDATE b5_service_inventory SET name=$1, version=$2, responsibilities=$3, dependencies=$4, updated_at=$5 WHERE id=$6', [u.name, u.version, j(u.responsibilities), j(deps), now, u.id]);
        else await ctx.db.query('INSERT INTO b5_service_inventory (id,name,version,responsibilities,dependencies,owner,escalation,updated_by,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [u.id, u.name, u.version, j(u.responsibilities), j(deps), 'UNASSIGNED', 'UNASSIGNED', actor, now]);
      }
      return this.list();
    },
    async list() {
      const rows = (await ctx.db.query('SELECT * FROM b5_service_inventory ORDER BY id')).rows;
      return rows.map((r) => ({ id: r.id, name: r.name, version: r.version, responsibilities: pj(r.responsibilities), dependencies: pj(r.dependencies), owner: r.owner, escalation: r.escalation, updatedAt: r.updated_at, kind: UNITS.find((u) => u.id === r.id)?.kind }));
    },
  }),
);
