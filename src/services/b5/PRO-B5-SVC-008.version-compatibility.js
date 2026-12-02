import fs from 'node:fs';
import { defineService } from '../../kernel/define.js';
import { cmpVersion } from '../../kernel/util.js';
import { UNITS } from '../../lib/service-manifest.js';

const major = (v) => parseInt(String(v).split('.')[0], 10);

export default defineService(
  { code: 'PRO-B5-SVC-008', key: 'b5VersionCompat', name: 'Service Version Compatibility', status: 'built' },
  (ctx) => ({
    isApiVersionSupported: (v) => ctx.config.b5.supportedApiVersions.includes(String(v)),
    /** Compares the code's declared service versions with the deployed inventory, and the applied migrations with the code's migration set. */
    async check() {
      const issues = [];
      const rows = (await ctx.db.query('SELECT id, version FROM b5_service_inventory')).rows;
      for (const u of UNITS.filter((x) => x.kind === 'service')) {
        const row = rows.find((r) => r.id === u.id);
        if (!row) { issues.push({ unit: u.id, problem: 'not in the deployed inventory (run inventory sync)' }); continue; }
        if (major(row.version) !== major(u.version)) issues.push({ unit: u.id, problem: `deployed major ${row.version} differs from code ${u.version}` });
        else if (cmpVersion(row.version, u.version) > 0) issues.push({ unit: u.id, problem: `deployed ${row.version} is newer than this code (${u.version}): rolling back needs the matching migration down-script` });
      }
      const files = fs.readdirSync(new URL('../../../migrations', import.meta.url)).filter((f) => /^\d+_.*\.sql$/.test(f) && !f.endsWith('.down.sql')).sort();
      const applied = new Set((await ctx.db.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
      for (const f of files) if (!applied.has(f)) issues.push({ unit: 'database', problem: `migration ${f} required by this code is not applied` });
      for (const a of applied) if (!files.includes(a)) issues.push({ unit: 'database', problem: `applied migration ${a} is unknown to this code (newer schema than code)` });
      return { compatible: issues.length === 0, supportedApiVersions: ctx.config.b5.supportedApiVersions, issues };
    },
  }),
);
