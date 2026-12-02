import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { notFound } from '../../kernel/errors.js';
import { iso, j, pj, sha256, uuid } from '../../kernel/util.js';
import { need, projectRoot } from './_util.js';

const INCLUDE = ['src', 'public', 'migrations', 'scripts', 'deploy', 'package.json']; const SKIP = new Set(['node_modules', '.git']);

export default defineService(
  { code: 'PRO-B6-DEP-001', key: 'b6ReproducibleBuild', name: 'Reproducible Build Manifest', status: 'built' },
  (ctx) => ({
    /** Sorted list of (path, sha256) for everything that ships, and one tree hash over it. Timestamps and ownership are not part of it, so the same source gives the same hash on any machine. */
    compute(root = projectRoot()) {
      const files = []; const walk = (p) => { if (!fs.existsSync(p)) return; const st = fs.statSync(p); if (st.isDirectory()) { for (const e of fs.readdirSync(p).sort()) if (!SKIP.has(e)) walk(path.join(p, e)); } else files.push({ path: path.relative(root, p).split(path.sep).join('/'), bytes: st.size, sha256: sha256(fs.readFileSync(p)) }); };
      for (const i of INCLUDE) walk(path.join(root, i)); files.sort((a, b) => (a.path < b.path ? -1 : 1)); return { files, treeHash: sha256(files.map((f) => `${f.path}\0${f.sha256}`).join('\n')) };
    },
    async record(principal, { root, release } = {}) {
      need(ctx, principal, 'release.manage'); const a = this.compute(root); const b = this.compute(root); const reproducible = a.treeHash === b.treeHash; const id = uuid(); const rel = release || JSON.parse(fs.readFileSync(path.join(root || projectRoot(), 'package.json'), 'utf8')).version;
      await ctx.db.query('INSERT INTO b6_build_manifests (id,release,tree_hash,files,created_by,created_at) VALUES ($1,$2,$3,$4,$5,$6)', [id, rel, a.treeHash, j(a.files), principal.userRef, iso(ctx.clock.now())]); return { id, release: rel, treeHash: a.treeHash, fileCount: a.files.length, reproducible };
    },
    /** What differs between a recorded build and the tree that is running now (changed, added, removed). */
    async verify(id, { root } = {}) {
      const m = (await ctx.db.query('SELECT * FROM b6_build_manifests WHERE id=$1', [id])).rows[0]; if (!m) throw notFound('manifest not found'); const old = new Map(pj(m.files, []).map((f) => [f.path, f.sha256])); const now = this.compute(root); const cur = new Map(now.files.map((f) => [f.path, f.sha256]));
      const changed = [...cur].filter(([p, h]) => old.has(p) && old.get(p) !== h).map(([p]) => p); const added = [...cur.keys()].filter((p) => !old.has(p)); const removed = [...old.keys()].filter((p) => !cur.has(p)); return { matches: now.treeHash === m.tree_hash, changed, added, removed };
    },
    async list() { return (await ctx.db.query('SELECT id, release, tree_hash, created_by, created_at FROM b6_build_manifests ORDER BY created_at DESC LIMIT 50')).rows; },
  }),
);
