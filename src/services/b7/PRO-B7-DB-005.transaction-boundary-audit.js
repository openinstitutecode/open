import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { need, projectRoot } from './_util.js';

const WRITE = /ctx\.db\.query\(\s*[`'"](?:\s*)(INSERT|UPDATE|DELETE)\b/gi;
function walk(d) { const o = []; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) o.push(...walk(p)); else if (e.name.endsWith('.js')) o.push(p); } return o; }

export default defineService(
  { code: 'PRO-B7-DB-005', key: 'b7TransactionAudit', name: 'Transaction Boundary Audit', status: 'built' },
  (ctx) => ({
    /** Static scan: for each method, how many distinct write statements it issues and whether the method body contains db.tx. Methods with two or more writes and no transaction are listed for human review; a write inside a loop counts as many. A finding is a question, not a defect (writes to unrelated rows can be independent). */
    scanSource(src, file = 'inline') {
      const out = []; const re = /^ {4}(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/gm; const marks = [...src.matchAll(re)].map((m) => ({ name: m[1], at: m.index })); marks.push({ name: null, at: src.length });
      for (let i = 0; i < marks.length - 1; i++) { const body = src.slice(marks[i].at, marks[i + 1].at); const writes = [...body.matchAll(WRITE)].length; const loop = /\b(for|while)\s*\(/.test(body) && writes > 0; const tx = /\.tx\s*\(/.test(body); if ((writes >= 2 || (loop && writes >= 1)) && !tx) out.push({ file, method: marks[i].name, writes, inLoop: loop }); }
      return out;
    },
    scan(principal, { dir = path.join(projectRoot(), 'src', 'services') } = {}) { need(ctx, principal, 'ops.manage'); const findings = []; for (const f of walk(dir)) findings.push(...this.scanSource(fs.readFileSync(f, 'utf8'), path.relative(projectRoot(), f))); return { findings, count: findings.length, note: 'Each entry has two or more writes (or a write in a loop) and no db.tx; review whether the writes must succeed or fail together.' }; },
  }),
);
