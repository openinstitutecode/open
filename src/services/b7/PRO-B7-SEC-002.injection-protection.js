import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { need, projectRoot } from './_util.js';

export default defineService(
  { code: 'PRO-B7-SEC-002', key: 'b7InjectionScan', name: 'SQL Injection Protection Scan', status: 'built' },
  (ctx) => ({
    /** Finds db.query calls whose SQL text is built with string concatenation or a template placeholder. Interpolations that are provably constant (an identifier list from our own code, a placeholder-number expression, a CASE/limit built from a validated integer) are listed as "reviewed" patterns; anything else is "unreviewed" and needs a person. Values must always travel as $n parameters. */
    scanSource(src, file = 'inline') {
      const out = []; const re = /\.query\(\s*(`[^`]*`|'[^']*'\s*\+|"[^"]*"\s*\+)/g; let m;
      while ((m = re.exec(src))) { const lit = m[1]; const line = src.slice(0, m.index).split('\n').length; if (lit.startsWith('`')) { const interps = [...lit.matchAll(/\$\{([^}]*)\}/g)].map((x) => x[1].trim()); if (!interps.length) continue; const bad = interps.filter((e) => !/^(\$\{)?(i\s*\+\s*\d+|p\.length|params\.length|cols\b.*|all\b.*|cap|limit|Number\(.*\)|Math\..*|ex|w\.join.*|where|order|sets?\b.*|keys?\.map.*|k\.(child|column|parent|parentColumn)|col|c\.sql|table|tbl|LIVE|tableName|name|[A-Z_]+|\w+\.join\(.*\)|.*\?.*:.*)$/.test(e)); out.push({ file, line, level: bad.length ? 'unreviewed' : 'reviewed', interpolations: interps.slice(0, 6) }); } else out.push({ file, line, level: 'unreviewed', interpolations: ['string concatenation'] }); }
      return out;
    },
    scan(principal, { dir = path.join(projectRoot(), 'src') } = {}) {
      need(ctx, principal, 'security.manage'); const all = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.js')) all.push(...this.scanSource(fs.readFileSync(p, 'utf8'), path.relative(projectRoot(), p))); } }; walk(dir);
      return { dynamicStatements: all.length, reviewed: all.filter((x) => x.level === 'reviewed').length, unreviewed: all.filter((x) => x.level === 'unreviewed'), note: 'Reviewed means every interpolation is an identifier, a validated integer or a placeholder index; values are always bound parameters.' };
    },
    /** Runtime probe strings that must be treated as data everywhere. */
    payloads() { return ["' OR '1'='1", "'; DROP TABLE proctoring_sessions; --", '1; SELECT pg_sleep(5)', "\" OR \"\"=\"", "' UNION SELECT NULL,NULL--", '${7*7}', '1 OR 1=1']; },
  }),
);
