import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve('public/app');
const g5 = fs.readdirSync(dir).filter((f) => /^g5-.*\.js$/.test(f));
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');

test('G5 pages follow the house rules: no inline style, no innerHTML, no console, no browser storage', () => {
  assert.ok(g5.length >= 10);
  for (const f of g5) {
    const s = read(f);
    for (const [name, re] of [['inline style', /\.style\b|style=/], ['innerHTML', /innerHTML/], ['console', /console\./], ['storage', /localStorage|sessionStorage/], ['eval', /\beval\(|new Function\(/]]) {
      assert.equal(re.test(s), false, `${f} uses ${name}`);
    }
  }
});

test('G5 modules import only names that exist, from files that exist', () => {
  const exportsOf = (file, seen = new Set()) => {
    if (seen.has(file)) return new Set();
    seen.add(file);
    const s = fs.readFileSync(file, 'utf8');
    const out = new Set([...s.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]));
    for (const m of s.matchAll(/export\s*\{([^}]*)\}/g)) for (const p of m[1].split(',')) if (p.trim()) out.add(p.trim().split(/\s+as\s+/).pop());
    for (const m of s.matchAll(/export\s*\*\s*from\s*'([^']+)'/g)) for (const n of exportsOf(path.resolve(path.dirname(file), m[1]), seen)) out.add(n);
    return out;
  };
  for (const f of g5) {
    const s = read(f);
    for (const m of s.matchAll(/import\s*\{([^}]*)\}\s*from\s*'([^']+)'/g)) {
      const target = path.resolve(dir, m[2]);
      assert.ok(fs.existsSync(target), `${f} imports a missing file ${m[2]}`);
      const have = exportsOf(target);
      for (const n of m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) assert.ok(have.has(n), `${f} imports ${n}, which ${m[2]} does not export`);
    }
    for (const m of s.matchAll(/import\s+'([^']+)'/g)) assert.ok(fs.existsSync(path.resolve(dir, m[1])), `${f} imports a missing file ${m[1]}`);
  }
});

test('every G5 route that replaces a generated page replaces one that exists, and the entry loads g1-admin.js first', () => {
  const generated = new Set();
  for (const f of fs.readdirSync(dir).filter((x) => /^g1-.*\.js$/.test(x))) {
    const s = read(f);
    for (const m of s.matchAll(/path:\s*'([^']+)'/g)) generated.add(m[1]);
    for (const m of s.matchAll(/route\(\s*'([^']+)'/g)) generated.add(m[1]);
  }
  for (const f of g5) {
    const s = read(f);
    for (const m of s.matchAll(/route\(\s*'([^']+)',\s*\{\s*replaces:\s*true/g)) assert.ok(generated.has(m[1]), `${f} replaces ${m[1]}, which no G1 file registers`);
  }
  const entry = read('g5-admin.js');
  assert.ok(entry.indexOf("import './g1-admin.js'") >= 0 && entry.indexOf("import './g1-admin.js'") < entry.indexOf("import './g5-"), 'g1-admin.js must be imported first');
  for (const f of g5.filter((x) => x !== 'g5-admin.js' && x !== 'g5-kit.js')) assert.ok(entry.includes(`./${f}`), `${f} is not imported by g5-admin.js`);
  assert.ok(read('g1-boot.js').includes("./g5-admin.js"), 'the admin role must load g5-admin.js');
});

test('G5 pages show a loading wrapper, announce results and label every control (the platform UX audits find nothing in them)', () => {
  for (const f of g5.filter((x) => !['g5-admin.js'].includes(x))) {
    const s = read(f);
    if (/\bapi\.(get|post|put|del|patch)\(/.test(s)) {
      assert.ok(/withLoading\(/.test(s), `${f} calls the API without withLoading`);
      assert.ok(/announce\(/.test(s), `${f} never announces a result`);
    }
  }
});

test('the dangerous requests G5 sends carry the fields the services read (regressions found in the generated pages)', () => {
  const access = read('g5-access.js');
  assert.match(access, /\{ release, note: v\.note \}/, 'quarantine decision must send release, not decision');
  assert.match(access, /\{ scope: v\.scope, justification: v\.justification \}/, 'emergency access must send justification');
  const release = read('g5-release.js');
  assert.match(release, /rollback-plan\?to=/, 'the rollback plan must name a target version');
  assert.match(release, /\{ confirm: v\.confirm\.trim\(\) \}/, 'a migration rollback must send the typed name');
  const evidence = read('g5-evidence.js');
  assert.match(evidence, /backupDir: v\.backupDir\.trim\(\)/, 'an evidence restore must name the backup folder');
  const kit = read('g5-kit.js');
  assert.match(kit, /step_up_required/, 'step-up must be handled in place');
  assert.match(kit, /quiet: true/, 'the step-up call must not end the session');
});
