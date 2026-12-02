import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { boot } from './helpers.js';
import { MAP } from '../scripts/b5-mapping.js';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const STATUSES = new Set(['VERIFIED_COMPLETE', 'IMPLEMENTED_UNVERIFIED', 'PARTIALLY_IMPLEMENTED', 'PRESENT_BUT_DISCONNECTED', 'MISSING', 'BLOCKED_EXTERNAL_DEPENDENCY', 'DUPLICATE_OR_OVERLAPPING', 'DEPRECATED']);
const csv = (text) => { const rows = []; let row = []; let f = ''; let q = false; for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; } else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else f += c; } return rows; };

test('traceability: every Batch 5 service is a catalogued requirement with a test, every catalogue code has exactly one register row with a valid status, every mapping points at something real (PRO-B5-QA-002)', async (x) => {
  const t = await boot(); x.after(t.close);
  const cat = fs.readFileSync(path.join(root, 'docs/BATCH5_CATALOGUE.md'), 'utf8'); const codes = [...cat.matchAll(/^- (PRO-B5-[A-Z]+(?:-[A-Z]+)?-\d{3}) — /gm)].map((m) => m[1]);
  assert.equal(codes.length, 589); assert.equal(new Set(codes).size, codes.length, 'no duplicate catalogue code');
  const tests = fs.readdirSync(path.join(root, 'tests')).filter((n) => /^batch5-(svc|api|jobs|events|notifications|data|governance)\.test\.js$/.test(n)).map((n) => fs.readFileSync(path.join(root, 'tests', n), 'utf8')).join('\n');
  const titles = [...tests.matchAll(/test\('((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]).join('\n'); const referenced = new Set(); for (const m of titles.matchAll(/\(([^()]*)\)\s*$/gm)) for (const tok of m[1].split(',').map((s) => s.trim())) { const mm = /^(?:PRO-B5-)?([A-Z]+(?:-[A-Z]+)?)-(\d{3})$/.exec(tok); if (mm) referenced.add(`PRO-B5-${mm[1]}-${mm[2]}`); }
  const b5 = t.ctx.registry.filter((s) => s.code.startsWith('PRO-B5-')); assert.ok(b5.filter((s) => s.status === 'built').length >= 100, `at least 100 complete services, found ${b5.filter((s) => s.status === 'built').length}`);
  const keys = new Set(); for (const s of b5) { assert.ok(codes.includes(s.code), `${s.code} is not in the catalogue`); assert.ok(path.basename(s.file).startsWith(s.code + '.'), `${s.file} must be named after ${s.code}`); assert.ok(!keys.has(s.key), `duplicate service key ${s.key}`); keys.add(s.key); assert.ok(referenced.has(s.code), `${s.code} has no test that names it`); assert.equal(typeof t.ctx.svc[s.key], 'object'); }
  assert.equal(new Set(b5.map((s) => s.code)).size, b5.length, 'one service per code');
  const rows = csv(fs.readFileSync(path.join(root, 'BATCH5_FEATURE_REGISTER.csv'), 'utf8')).filter((r) => r.length > 1); const head = rows.shift();
  assert.deepEqual(head, ['feature_code', 'feature_name', 'batch4_code', 'status', 'existing_files', 'new_files', 'api_routes', 'database_changes', 'frontend_pages', 'dependencies', 'acceptance_criteria', 'test_status', 'verification_evidence', 'notes']);
  assert.deepEqual(rows.map((r) => r[0]), codes, 'one row per catalogue code, in catalogue order'); assert.ok(rows.every((r) => STATUSES.has(r[3])));
  const byCode = new Map(rows.map((r) => [r[0], r])); for (const s of b5) assert.ok(['VERIFIED_COMPLETE', 'PARTIALLY_IMPLEMENTED'].includes(byCode.get(s.code)[3]), `${s.code} is ${byCode.get(s.code)[3]}`);
  for (const [code, [targets]] of Object.entries(MAP)) { assert.ok(codes.includes(code), `${code} is not a catalogue code`); assert.ok(!b5.some((s) => s.code === code), `${code} is both implemented and mapped (duplicate record)`); for (const tg of targets) assert.ok(tg.startsWith('PRO-B5-') ? codes.includes(tg) : /^PRO-[A-Z0-9]+-\d{3}$/.test(tg)); }
  for (const r of rows.filter((r) => r[3] === 'VERIFIED_COMPLETE' && !b5.some((s) => s.code === r[0]))) assert.ok(r[12], `${r[0]} claims verification without evidence`);
  const old = JSON.parse(fs.readFileSync(path.join(root, 'REGISTER.json'), 'utf8')).summary; assert.equal(old.total, 282); assert.equal(old.unbuilt, 0, 'the Batch 4 register is intact');
});
