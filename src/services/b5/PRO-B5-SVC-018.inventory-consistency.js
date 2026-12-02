import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { areaOf, UNITS } from '../../lib/service-manifest.js';

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

export default defineService(
  { code: 'PRO-B5-SVC-018', key: 'b5InventoryConsistency', name: 'Service Inventory Consistency', status: 'built' },
  (ctx) => ({
    /** Undocumented = a loaded service whose area belongs to no unit. Unregistered = a PRO-*.js file on disk that did not register. Obsolete = a unit/inventory row with nothing behind it. */
    async check({ servicesDir } = {}) {
      const dir = servicesDir || path.resolve(new URL('../', import.meta.url).pathname);
      const findings = [];
      const claimed = new Set(UNITS.flatMap((u) => u.areas));
      const loadedAreas = new Set(ctx.registry.map((s) => areaOf(s.code)));
      for (const a of loadedAreas) if (!claimed.has(a)) findings.push({ kind: 'undocumented', detail: `services in area ${a} belong to no unit in the manifest` });
      const loadedFiles = new Set(ctx.registry.map((s) => path.basename(s.file)));
      for (const f of walk(dir)) { const b = path.basename(f); if (/^PRO-.*\.js$/.test(b) && !loadedFiles.has(b)) findings.push({ kind: 'unregistered', detail: `${path.relative(dir, f)} did not register a service` }); }
      for (const u of UNITS) for (const a of u.areas) if (!loadedAreas.has(a)) findings.push({ kind: 'obsolete', detail: `unit ${u.id} lists area ${a} but no service is loaded for it` });
      const rows = (await ctx.db.query('SELECT id, owner FROM b5_service_inventory')).rows; const ids = new Set(UNITS.map((u) => u.id));
      for (const r of rows) { if (!ids.has(r.id)) findings.push({ kind: 'obsolete', detail: `inventory row ${r.id} has no unit in the manifest` }); if (r.owner === 'UNASSIGNED') findings.push({ kind: 'ownership', detail: `unit ${r.id} has no assigned owner` }); }
      for (const id of ids) if (!rows.some((r) => r.id === id)) findings.push({ kind: 'unregistered', detail: `unit ${id} is not in the inventory table (run sync)` });
      return { ok: findings.filter((f) => f.kind !== 'ownership').length === 0, findings };
    },
  }),
);
