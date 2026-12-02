import path from 'node:path';
import fs from 'node:fs';
import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-B6-SEC-007', key: 'b6PathGuard', name: 'Path Traversal Protection', status: 'built' },
  () => ({
    /** Resolves `rel` inside `root` or throws. Rejects NUL bytes, absolute paths, ".." escapes, and (when the target exists) symlinks that leave the root. */
    resolveInside(root, rel) {
      const r = String(rel ?? ''); if (!r || r.includes('\0') || /^[a-zA-Z]:|^[\\/]/.test(r)) throw forbidden('path not allowed', 'path_not_allowed');
      const base = path.resolve(root); const full = path.resolve(base, r); if (full !== base && !full.startsWith(base + path.sep)) throw forbidden('path escapes its directory', 'path_traversal');
      if (fs.existsSync(full)) { const real = fs.realpathSync(full); const realBase = fs.realpathSync(base); if (real !== realBase && !real.startsWith(realBase + path.sep)) throw forbidden('path escapes its directory through a link', 'path_traversal'); } return full;
    },
    /** A single safe file name segment (ids from clients become file names in a few places). */
    segment(name) { const s = String(name ?? ''); if (!/^[A-Za-z0-9._-]{1,128}$/.test(s) || s === '.' || s === '..' || s.includes('..')) throw forbidden('invalid name', 'bad_segment'); return s; },
  }),
);
