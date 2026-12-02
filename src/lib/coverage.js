// Parsing and gating of lcov coverage data (PRO-B9-QA-003). Pure functions: no file or process access, so they are unit-tested directly.

/** Parses lcov text into per-file counts. Unknown lines are ignored; a file section without SF is ignored. */
export function parseLcov(text) {
  const files = []; let cur = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    if (line.startsWith('SF:')) { cur = { file: line.slice(3), lines: { found: 0, hit: 0 }, branches: { found: 0, hit: 0 }, functions: { found: 0, hit: 0 }, uncovered: [] }; continue; }
    if (!cur) continue;
    const i = line.indexOf(':'); const key = i < 0 ? line : line.slice(0, i); const val = i < 0 ? '' : line.slice(i + 1);
    if (key === 'LF') cur.lines.found = Number(val) || 0; else if (key === 'LH') cur.lines.hit = Number(val) || 0;
    else if (key === 'BRF') cur.branches.found = Number(val) || 0; else if (key === 'BRH') cur.branches.hit = Number(val) || 0;
    else if (key === 'FNF') cur.functions.found = Number(val) || 0; else if (key === 'FNH') cur.functions.hit = Number(val) || 0;
    else if (key === 'DA') { const [n, h] = val.split(','); if (Number(h) === 0) cur.uncovered.push(Number(n)); }
    else if (key === 'end_of_record') { files.push(cur); cur = null; }
  }
  if (cur) files.push(cur);
  return files;
}
const pct = (hit, found) => (found > 0 ? Math.round((hit / found) * 10000) / 100 : 100);
export function totals(files) {
  const t = { lines: { found: 0, hit: 0 }, branches: { found: 0, hit: 0 }, functions: { found: 0, hit: 0 } };
  for (const f of files) for (const k of Object.keys(t)) { t[k].found += f[k].found; t[k].hit += f[k].hit; }
  return { files: files.length, linesPct: pct(t.lines.hit, t.lines.found), branchesPct: pct(t.branches.hit, t.branches.found), functionsPct: pct(t.functions.hit, t.functions.found), lines: t.lines, branches: t.branches, functions: t.functions };
}
/** The part of the source tree a file belongs to: src/services/<folder>, src/kernel, src/lib, src/api, or its top folder. */
export function areaOf(file) {
  const rel = String(file).replace(/\\/g, '/').replace(/^.*?\/src\//, 'src/').replace(/^(\.\/)/, ''); const parts = rel.split('/');
  if (parts[0] !== 'src') return parts[0] || 'other'; if (parts[1] === 'services') return parts[2] && !parts[2].endsWith('.js') ? `services/${parts[2]}` : 'services'; return parts[1] && !parts[1].endsWith('.js') ? parts[1] : 'src';
}
export const relPath = (file) => String(file).replace(/\\/g, '/').replace(/^.*?\/src\//, 'src/');
export function byArea(files) {
  const groups = new Map(); for (const f of files) { const a = areaOf(f.file); if (!groups.has(a)) groups.set(a, []); groups.get(a).push(f); }
  return [...groups.entries()].map(([area, list]) => ({ area, ...totals(list) })).sort((x, y) => x.branchesPct - y.branchesPct);
}
/** Files with the most untested branches first (then lines): where a new test buys the most. */
export function weakest(files, n = 20, { minLines = 10 } = {}) {
  return files.filter((f) => f.lines.found >= minLines).map((f) => ({ file: relPath(f.file), linesPct: pct(f.lines.hit, f.lines.found), branchesPct: pct(f.branches.hit, f.branches.found), missedBranches: f.branches.found - f.branches.hit, missedLines: f.lines.found - f.lines.hit, missedFunctions: f.functions.found - f.functions.hit }))
    .sort((a, b) => b.missedBranches - a.missedBranches || b.missedLines - a.missedLines).slice(0, n);
}
export const DEFAULT_FLOORS = { linesPct: 95, branchesPct: 80, functionsPct: 85 };
/** Baseline snapshot kept in the repository: overall figures and, for files with enough code, each file's figures. */
export function makeBaseline(files, { minLines = 15 } = {}) {
  const t = totals(files); const per = {}; for (const f of files) if (f.lines.found >= minLines) per[relPath(f.file)] = { l: pct(f.lines.hit, f.lines.found), b: pct(f.branches.hit, f.branches.found), f: pct(f.functions.hit, f.functions.found) };
  return { version: 1, totals: { linesPct: t.linesPct, branchesPct: t.branchesPct, functionsPct: t.functionsPct, files: t.files }, files: per };
}
/**
 * The gate. Fails when overall coverage is under the floors, or has dropped more than `tolerance` points from the baseline, or when a file that
 * the baseline knows has lost more than `fileTolerance` points of line or branch coverage. New files are held to the lines floor only.
 */
export function gate(files, baseline = null, { floors = DEFAULT_FLOORS, tolerance = 0.5, fileTolerance = 3, minLines = 15 } = {}) {
  const t = totals(files); const problems = [];
  for (const k of ['linesPct', 'branchesPct', 'functionsPct']) if (t[k] < floors[k]) problems.push({ kind: 'floor', metric: k, actual: t[k], required: floors[k] });
  const regressions = [];
  if (baseline) {
    for (const k of ['linesPct', 'branchesPct', 'functionsPct']) if (baseline.totals?.[k] !== undefined && t[k] < baseline.totals[k] - tolerance) problems.push({ kind: 'overall_regression', metric: k, actual: t[k], baseline: baseline.totals[k] });
    for (const f of files) { if (f.lines.found < minLines) continue; const p = relPath(f.file); const b = baseline.files?.[p]; const l = pct(f.lines.hit, f.lines.found), br = pct(f.branches.hit, f.branches.found);
      if (!b) { if (l < floors.linesPct - 30) regressions.push({ file: p, kind: 'new_file_untested', linesPct: l }); continue; }
      if (l < b.l - fileTolerance) regressions.push({ file: p, kind: 'lines', was: b.l, now: l }); if (f.branches.found >= 6 && br < b.b - fileTolerance * 2) regressions.push({ file: p, kind: 'branches', was: b.b, now: br }); }
    const present = new Set(files.map((f) => relPath(f.file))); const missing = Object.keys(baseline.files || {}).filter((p) => !present.has(p)); if (missing.length) regressions.push({ kind: 'files_missing_from_run', files: missing.slice(0, 10), count: missing.length });
  }
  for (const r of regressions) problems.push({ ...r, kind: 'file_regression', reason: r.kind });
  return { ok: problems.length === 0, problems, totals: t };
}
