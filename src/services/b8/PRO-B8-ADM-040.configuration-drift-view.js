import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import fs from 'node:fs';
import path from 'node:path';

export default defineService(
  { code: 'PRO-B8-ADM-040', key: 'b8AdmDrift', name: "Configuration Drift View", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** Three kinds of drift: migrations applied versus files shipped, environment variables set versus those the example file documents, and policies whose stored version does not match their latest version row. */
    async check(p, { root = new URL('../../../', import.meta.url).pathname } = {}) {
      need(ctx, p, 'config.manage', 'admin.console'); const applied = new Set((await rows(ctx, 'SELECT name FROM schema_migrations')).map((r) => r.name)); const files = fs.readdirSync(path.join(root, 'migrations')).filter((n) => /^\d+_.*\.sql$/.test(n) && !n.endsWith('.down.sql')).sort(); const notApplied = files.filter((f) => !applied.has(f)); const unknown = [...applied].filter((a) => !files.includes(a));
      const exPath = path.join(root, '.env.example'); const documented = fs.existsSync(exPath) ? new Set([...fs.readFileSync(exPath, 'utf8').matchAll(/^#?\s*(PROCTOR_[A-Z0-9_]+)=/gm)].map((m) => m[1])) : null; const setVars = Object.keys(process.env).filter((k) => k.startsWith('PROCTOR_')); const undocumented = documented ? setVars.filter((k) => !documented.has(k)) : []; const missing = documented ? [...documented].filter((k) => !(k in process.env)) : [];
      const pol = await rows(ctx, 'SELECT p.id,p.name,p.current_version, (SELECT MAX(version) FROM proctoring_policy_versions v WHERE v.policy_id=p.id) AS latest FROM proctoring_policies p WHERE p.institution_id=$1', [p.inst]); const policyMismatch = pol.filter((x) => Number(x.current_version) !== Number(x.latest)).map((x) => ({ id: x.id, name: x.name, current: Number(x.current_version), latest: Number(x.latest) }));
      return { migrations: { shipped: files.length, applied: applied.size, notApplied, unknownApplied: unknown }, environment: { documentedFile: !!documented, undocumentedSet: undocumented, documentedButUnset: missing }, policies: { mismatched: policyMismatch }, drifted: notApplied.length > 0 || unknown.length > 0 || undocumented.length > 0 || policyMismatch.length > 0, note: 'Unset documented variables are listed for awareness; many are optional.' };
    },
  }),
);
