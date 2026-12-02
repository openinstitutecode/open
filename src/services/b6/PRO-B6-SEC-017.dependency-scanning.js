import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';
import { auditAs, need, projectRoot, rangeHit, recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B6-SEC-017', key: 'b6DependencyScan', name: 'Dependency Vulnerability Scanning', status: 'built' },
  (ctx) => ({
    /** Installed or declared dependencies: package-lock.json when present, else node_modules, else the exact versions declared in package.json. */
    inventory(root = projectRoot()) {
      const out = new Map(); const add = (n, v, src) => { if (n && v && /^\d/.test(String(v).replace(/^[\^~=v]/, ''))) out.set(`${n}@${String(v).replace(/^[\^~=v]/, '')}`, { package: n, version: String(v).replace(/^[\^~=v]/, ''), source: src }); };
      const lock = path.join(root, 'package-lock.json'); if (fs.existsSync(lock)) { const l = JSON.parse(fs.readFileSync(lock, 'utf8')); for (const [k, v] of Object.entries(l.packages || {})) if (k.startsWith('node_modules/')) add(k.split('node_modules/').pop(), v.version, 'lockfile'); }
      const nm = path.join(root, 'node_modules'); if (!out.size && fs.existsSync(nm)) for (const d of fs.readdirSync(nm)) { const pj = path.join(nm, d, 'package.json'); if (fs.existsSync(pj)) { const p = JSON.parse(fs.readFileSync(pj, 'utf8')); add(p.name, p.version, 'node_modules'); } }
      const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); if (!out.size) for (const sect of ['dependencies', 'optionalDependencies', 'devDependencies']) for (const [n, v] of Object.entries(pkg[sect] || {})) add(n, v, `package.json:${sect}`);
      return [...out.values()];
    },
    /** Advisories are imported from a file the operator downloads elsewhere (OSV/npm audit JSON reduced to package, range, severity); this host is not assumed to be online. */
    async importAdvisories(principal, list, source = 'manual') {
      need(ctx, principal, 'security.manage'); if (!Array.isArray(list) || !list.length || list.length > 5000) throw badRequest('advisories must be a list of 1-5000 entries'); let n = 0;
      for (const a of list) { if (!a.id || !a.package || !a.range || !['low', 'moderate', 'high', 'critical'].includes(a.severity)) throw badRequest(`advisory ${a.id || '?'} is missing id, package, range or a valid severity`); await ctx.db.query('DELETE FROM b6_advisories WHERE id=$1', [String(a.id)]); await ctx.db.query('INSERT INTO b6_advisories (id,package,vulnerable_range,severity,summary,fixed_in,source,imported_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [String(a.id), a.package, a.range, a.severity, String(a.summary || '').slice(0, 300), a.fixedIn || null, source, iso(ctx.clock.now())]); n++; }
      await auditAs(ctx, principal, 'advisories.import', 'advisories', source, { count: n }); return { imported: n };
    },
    async scan(principal = { userRef: 'system' }, { root } = {}) {
      const inv = this.inventory(root); const adv = (await ctx.db.query('SELECT * FROM b6_advisories')).rows; const hits = []; const now = iso(ctx.clock.now());
      for (const d of inv) for (const a of adv) if (a.package === d.package && rangeHit(d.version, a.vulnerable_range)) {
        hits.push({ package: d.package, version: d.version, advisory: a.id, severity: a.severity, fixedIn: a.fixed_in });
        const ex = (await ctx.db.query('SELECT id, status FROM b6_dep_findings WHERE package=$1 AND version=$2 AND advisory_id=$3', [d.package, d.version, a.id])).rows[0];
        if (!ex) await ctx.db.query("INSERT INTO b6_dep_findings (id,package,version,advisory_id,status,first_seen_at,updated_at) VALUES ($1,$2,$3,$4,'open',$5,$5)", [uuid(), d.package, d.version, a.id, now]);
      }
      // a finding whose package version is no longer installed is fixed
      for (const f of (await ctx.db.query("SELECT id, package, version FROM b6_dep_findings WHERE status='open'")).rows) if (!inv.some((d) => d.package === f.package && d.version === f.version)) await ctx.db.query("UPDATE b6_dep_findings SET status='fixed', remediation=COALESCE(remediation,'version no longer installed'), updated_at=$1 WHERE id=$2", [now, f.id]);
      const critical = hits.filter((h) => h.severity === 'critical' || h.severity === 'high').length; await recordRun(ctx, 'dependency_scan', hits.map((h) => ({ kind: h.severity, detail: `${h.package}@${h.version} ${h.advisory}` })), principal.userRef);
      return { scanned: inv.length, advisoriesKnown: adv.length, vulnerable: hits.length, highOrCritical: critical, hits, note: adv.length ? null : 'No advisories imported yet: a clean result here means nothing was checked against.' };
    },
  }),
);
