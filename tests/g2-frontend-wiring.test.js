import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Batch G2: static checks that the candidate pages are wired to real things. No browser needed.
const root = path.resolve('.');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const g2Files = fs.readdirSync(path.join(root, 'public/app')).filter((f) => /^g2-.*\.js$/.test(f));

/** Every route the server declares, as [method, regex]. */
function serverRoutes() {
  const out = [];
  const files = [
    ['src/api/routes-g2.js', 'g2'],
    ['src/api/routes-b8.js', 'b8'],
    ['src/api/routes-b9.js', 'b9'],
    ['src/api/routes.js', 'core'],
  ];
  for (const [file, kind] of files) {
    const s = read(file);
    for (const m of s.matchAll(
      /\b(add|me|adm|c|a|inv|rev|eo|pub)\(\s*([`'])(GET|POST|PUT|DELETE|PATCH)\2,\s*([`'])([^`']+)\4/g,
    )) {
      let [, fn, , method, , p] = m;
      p = p.replace('${P}', kind === 'g2' ? '/v1/g2' : '/v1/b8');
      if (kind === 'g2') {
        if (fn === 'me') p = `/v1/g2/me${p}`;
        else if (fn === 'adm') p = `/v1/g2${p}`;
      }
      if ((kind === 'b8' || kind === 'b9') && !p.startsWith('/v1')) {
        if (fn === 'c') p = `/v1/b8/me${p}`;
        else if (fn === 'a') p = `/v1/b8/adm${p}`;
        else if (['inv', 'rev', 'eo', 'pub'].includes(fn)) p = `/v1/b8${p}`;
      }
      out.push([
        method,
        new RegExp(`^${p.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/:[A-Za-z]+/g, '[^/]+')}$`),
      ]);
    }
  }
  return out;
}

test('every API address the G2 pages call is a route the server really has (FE-CAN-101 to 177)', () => {
  const routes = serverRoutes();
  assert.ok(routes.length > 200, `expected the route table to be read, got ${routes.length}`);
  const verb = { get: 'GET', post: 'POST', put: 'PUT', del: 'DELETE', putRaw: 'PUT' };
  const missing = [];
  let checked = 0;
  for (const file of g2Files) {
    const src = read(`public/app/${file}`);
    for (const m of src.matchAll(/api\.(get|post|put|del|putRaw)\(\s*([`'])(.+?)\2/g)) {
      let url = m[3]
        .replace(/\$\{(?:ME|sessionApi)\(sid\)\}/g, '/v1/g2/me/sessions/X')
        .replace(/\$\{B8\(sid\)\}/g, '/v1/b8/me/sessions/X')
        .replace(/\$\{G2\}/g, '/v1/g2/me')
        .replace(/\$\{B8\}/g, '/v1/b8/me')
        .replace(/\$\{pairingBase\}/g, '/v1/b8/me/sessions/X/secondary/pairing')
        .replace(/\$\{[^}]+\}/g, 'X')
        .split('?')[0];
      if (url === 'X/questions' || url.startsWith('X/'))
        url = url.replace(/^X/, '/v1/g2/me/sessions/X'); // sessionApi(sid) written inline
      if (url.startsWith('/healthz')) continue;
      checked += 1;
      if (!routes.some(([method, rx]) => method === verb[m[1]] && rx.test(url)))
        missing.push(`${file}: ${verb[m[1]]} ${m[3]}`);
    }
  }
  assert.ok(checked > 120, `only ${checked} calls were checked`);
  assert.deepEqual(missing, []);
});

test('G2 routes carry unique FE-CAN codes that exist in the frontend register', () => {
  const register = read('docs/MEASUR-Frontend-Register.md');
  const seen = new Map();
  const bad = [];
  for (const file of g2Files) {
    const src = read(`public/app/${file}`);
    for (const m of src.matchAll(/route\(\s*'([^']+)',\s*\{[^}]*?code:\s*'(FE-CAN-\d+)'/g)) {
      const [, pattern, code] = m;
      if (!register.includes(`| ${code} |`) && !register.includes(`${code} |`))
        bad.push(`${code} (${pattern}) is not in the register`);
      seen.set(pattern, code);
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(seen.size >= 40, `expected at least 40 routes, found ${seen.size}`);
});

test('G2 pages never use inline event attributes, inline styles in markup, eval or localStorage keys outside the g2 namespace', () => {
  const problems = [];
  for (const file of g2Files) {
    const src = read(`public/app/${file}`);
    if (/\bon(click|change|input|submit)\s*=\s*["']/.test(src))
      problems.push(`${file}: inline event attribute`);
    if (/\beval\(|new Function\(/.test(src)) problems.push(`${file}: eval`);
    if (/style=["']/.test(src)) problems.push(`${file}: inline style attribute`);
    for (const m of src.matchAll(/local\.(?:get|set)\(\s*'([^']+)'/g))
      if (!/^g[12]\./.test(m[1])) problems.push(`${file}: storage key ${m[1]}`);
  }
  assert.deepEqual(problems, []);
});

test('the G2 stylesheet uses only brand tokens for colour, never a stray hex, apart from the QR white and the camera greens', () => {
  const css = read('public/app/g2-candidate.css');
  const allowed = new Set(['#fff', '#000', '#5fe0a0', '#e7dcc8', '#cfd6d3', '#a9c4bd', '#8ca0a8']);
  const found = [...css.matchAll(/#[0-9a-fA-F]{3,6}\b/g)]
    .map((m) => m[0].toLowerCase())
    .filter((h) => !allowed.has(h));
  assert.deepEqual([...new Set(found)], []);
  assert.match(css, /:focus-visible/);
});
