import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { boot } from './helpers.js';

const toRe = (p) => new RegExp('^' + p.replace(/:[A-Za-z]+/g, '[^/]+') + '$');

test('support page: no inline script, served with the app CSP, and every API call it makes matches a real route (PRO-B7-SUP-001, PRO-B7-SUP-002, PRO-B7-SUP-009, PRO-B7-SUP-010, PRO-B7-SUP-011, PRO-B7-SUP-012, PRO-B7-SUP-013)', async (x) => {
  const t = await boot(); x.after(t.close); const html = fs.readFileSync('public/app/support.html', 'utf8'); assert.equal(/<script(?![^>]*\bsrc=)/i.test(html), false); assert.equal(/\son[a-z]+=/i.test(html), false); assert.match(html, /<html lang="en">/); assert.match(html, /role="status"/);
  const js = fs.readFileSync('public/app/support.js', 'utf8'); const calls = [...js.matchAll(/api\.(get|post|put|del)\(\s*[`'"]([^`'"]+)[`'"]/g)].map((m) => [m[1].toUpperCase().replace('DEL', 'DELETE'), m[2].replace(/\$\{[^}]+\}/g, 'x').split('?')[0]]); assert.ok(calls.length >= 12);
  const missing = calls.filter(([m, p]) => !t.ctx.routes.some((r) => r.method === m && toRe(r.path).test(p))); assert.deepEqual(missing, []); const sessionPaths = [...js.matchAll(/\[\s*'[A-Za-z ]+',\s*`([^`]+)`\s*\]/g)].map((m) => m[1].replace(/\$\{[^}]+\}/g, 'x')); assert.equal(sessionPaths.length, 5); for (const p of sessionPaths) assert.ok(t.ctx.routes.some((r) => r.method === 'GET' && toRe(r.path).test(p)), p);
  for (const f of ['support.html', 'support.js']) { const r = await t.api('GET', `/app/${f}`, {}); assert.equal(r.status, 200, f); }
  assert.ok(/status\(/.test(js) && /announce\(/.test(js)); assert.equal(/innerHTML/.test(js), false);
});
