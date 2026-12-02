#!/usr/bin/env node
// Syntax-checks every JavaScript file in the kiosk with `node --check`. Cheap gate that runs without Electron.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'build') continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else if (/\.(js|mjs|cjs)$/.test(e.name)) files.push(p);
  }
})(root);
let bad = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) { bad += 1; process.stderr.write(`FAIL ${path.relative(root, f)}\n${r.stderr}\n`); }
}
process.stdout.write(`${files.length - bad}/${files.length} files OK\n`);
process.exit(bad ? 1 : 0);
