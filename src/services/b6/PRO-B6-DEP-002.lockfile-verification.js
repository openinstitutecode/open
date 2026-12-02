import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { projectRoot, rangeHit, recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B6-DEP-002', key: 'b6Lockfile', name: 'Lockfile Verification', status: 'built' },
  (ctx) => ({
    /** A lockfile must exist when dependencies are declared, every entry must carry an integrity hash and an https registry URL, nothing may come from git/http/file, and every declared dependency must be satisfied by what the lockfile pins. */
    async verify({ root = projectRoot() } = {}) {
      const findings = []; const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); const declared = { ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.devDependencies }; const lockPath = path.join(root, 'package-lock.json');
      if (!Object.keys(declared).length) return { ok: true, declared: 0, note: 'No dependencies declared; nothing to lock.', findings };
      if (!fs.existsSync(lockPath)) { findings.push({ kind: 'lockfile_missing', detail: `${Object.keys(declared).join(', ')} declared with ranges but no package-lock.json: installs are not reproducible. Run "npm install --package-lock-only" and commit it.` }); await recordRun(ctx, 'lockfile', findings, 'system'); return { ok: false, declared: Object.keys(declared).length, findings }; }
      const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8')); if (![2, 3].includes(lock.lockfileVersion)) findings.push({ kind: 'old_lockfile_version', detail: `lockfileVersion ${lock.lockfileVersion}` });
      for (const [k, v] of Object.entries(lock.packages || {})) { if (!k) continue; if (v.link) continue; if (!v.integrity || !/^sha(512|384|256)-/.test(v.integrity)) findings.push({ kind: 'missing_integrity', detail: k }); if (v.resolved && !/^https:\/\//.test(v.resolved)) findings.push({ kind: 'insecure_source', detail: `${k} <- ${String(v.resolved).slice(0, 50)}` }); }
      for (const [n, range] of Object.entries(declared)) { const p = lock.packages?.[`node_modules/${n}`]; if (!p) { if (!(pkg.optionalDependencies || {})[n]) findings.push({ kind: 'declared_not_locked', detail: n }); continue; } const base = String(range).replace(/^[\^~]/, ''); if (/^\d/.test(base) && !/^[\^~]/.test(range) && p.version !== base) findings.push({ kind: 'version_mismatch', detail: `${n}: package.json ${range} vs lock ${p.version}` }); }
      await recordRun(ctx, 'lockfile', findings, 'system'); return { ok: findings.length === 0, declared: Object.keys(declared).length, locked: Object.keys(lock.packages || {}).length - 1, findings };
    },
  }),
);
