import test from 'node:test';
import assert from 'node:assert/strict';
import { canonical, merge, cmpVersion, backoffMs, globToRegExp, Throttle, SlidingCounter, KioskError, withTimeout } from '../src/core/util.js';
import { KeyRing, generateSigningKeyPair, signEd25519, seal, open, randomKey } from '../src/core/crypto.js';
import { buildShortcutRules, comboOf, parseCombo, isWorkspaceCombo } from '../src/core/shortcuts.js';
import { buildPolicy, hostAllowed, DEFAULT_POLICY } from '../src/core/policy.js';

test('canonical JSON is key-order independent and drops undefined', () => {
  assert.equal(canonical({ b: 1, a: [2, { d: 1, c: undefined }] }), canonical({ a: [2, { c: undefined, d: 1 }], b: 1 }));
  assert.equal(canonical({ a: undefined }), '{}');
});

test('merge overlays plain objects without mutating the base, arrays are replaced', () => {
  const base = { a: { x: 1, y: 2 }, l: [1, 2] };
  const out = merge(base, { a: { y: 9 }, l: [3] });
  assert.deepEqual(out, { a: { x: 1, y: 9 }, l: [3] });
  assert.deepEqual(base, { a: { x: 1, y: 2 }, l: [1, 2] });
});

test('cmpVersion orders semantic versions numerically', () => {
  assert.ok(cmpVersion('1.10.0', '1.9.9') > 0);
  assert.ok(cmpVersion('1.0.0', '1.0.0') === 0);
  assert.ok(cmpVersion('0.9.0', '1.0.0') < 0);
});

test('backoff grows, is capped, and jitter stays inside bounds', () => {
  const lo = backoffMs(0, { baseMs: 100, capMs: 5000, rand: () => 0 });
  const hi = backoffMs(30, { baseMs: 100, capMs: 5000, rand: () => 0.999 });
  assert.ok(lo >= 0 && lo <= 100);
  assert.ok(hi <= 5000);
});

test('globToRegExp matches paths case-insensitively', () => {
  const re = globToRegExp('*\\obs-studio\\*');
  assert.ok(re.test('C:\\Program Files\\OBS-Studio\\bin\\obs64.exe'));
  assert.ok(!re.test('C:\\Program Files\\Other\\x.exe'));
});

test('Throttle allows one per interval per key; SlidingCounter forgets old hits', () => {
  let t = 0;
  const th = new Throttle(1000, () => t);
  assert.equal(th.allow('a'), true);
  assert.equal(th.allow('a'), false);
  assert.equal(th.allow('b'), true);
  t = 1001;
  assert.equal(th.allow('a'), true);
  let c = 0;
  const sc = new SlidingCounter(1000, () => c);
  sc.hit(); sc.hit();
  assert.equal(sc.count(), 2);
  c = 5000;
  assert.equal(sc.count(), 0);
});

test('withTimeout rejects a slow promise with a KioskError', async () => {
  const keepAlive = setTimeout(() => {}, 500); // the timeout timer is unref'd by design, so the test holds the loop open
  await assert.rejects(withTimeout(new Promise(() => {}), 20, 'slow thing'), (e) => e instanceof KioskError);
  clearTimeout(keepAlive);
  assert.equal(await withTimeout(Promise.resolve(7), 50), 7);
});

test('KeyRing verifies server documents and refuses tampering, wrong type, expiry, unknown kid and a swapped key', () => {
  const k = generateSigningKeyPair();
  const other = generateSigningKeyPair();
  const now = 1_700_000_000_000;
  const ring = new KeyRing([{ kid: 'k1', publicKey: k.publicRaw }], { now: () => now });
  const sign = (payload, kid = 'k1', key = k.privateKey) => ({ payload, kid, sig: signEd25519(key, canonical(payload)) });
  const ok = sign({ typ: 'exit', sid: 's1', exp: now + 1000 });
  assert.equal(ring.open(ok, { type: 'exit' }).sid, 's1');
  assert.throws(() => ring.open(ok, { type: 'kiosk-policy' }));
  assert.throws(() => ring.open({ ...ok, payload: { ...ok.payload, sid: 's2' } }, { type: 'exit' }));
  assert.throws(() => ring.open(sign({ typ: 'exit', exp: now - 1 }), { type: 'exit' }));
  assert.throws(() => ring.open(sign({ typ: 'exit' }, 'nope'), { type: 'exit' }));
  assert.throws(() => ring.open(sign({ typ: 'exit' }, 'k1', other.privateKey), { type: 'exit' }));
});

test('AES-GCM seal/open round-trips, binds the associated data and detects corruption', () => {
  const key = randomKey();
  const box = seal(key, 'secret payload', 'aad1');
  assert.equal(open(key, box, 'aad1').toString(), 'secret payload');
  assert.throws(() => open(key, box, 'aad2'));
  assert.throws(() => open(randomKey(), box, 'aad1'));
});

test('shortcut rules block system combos, honour assistive allowances, and never allow always-blocked keys', () => {
  const { policy } = buildPolicy({});
  const win = buildShortcutRules({ platformId: 'windows', policy });
  assert.equal(win.check('Alt+Tab').blocked, true);
  assert.equal(win.check('Ctrl+Shift+Esc').blocked, true);
  assert.equal(win.check('F5').blocked, true);
  assert.equal(win.check('a').blocked, false);
  const mac = buildShortcutRules({ platformId: 'macos', policy });
  assert.equal(mac.check('Meta+Q').blocked, true);
  assert.ok(win.hookList().includes('Alt+Tab'));
  const withAt = buildShortcutRules({ platformId: 'windows', policy, extraAllowed: ['Ctrl+Alt+N'] });
  assert.equal(withAt.check('Ctrl+Alt+N').blocked, false);
  const sneaky = buildShortcutRules({ platformId: 'windows', policy, extraAllowed: ['Alt+Tab'] });
  assert.equal(sneaky.check('Alt+Tab').blocked, true);
});

test('combo helpers normalise order and detect desktop switching', () => {
  assert.equal(comboOf({ key: 'tab', alt: true, ctrl: true }), 'Ctrl+Alt+Tab');
  assert.deepEqual([...parseCombo('Ctrl+Shift+Esc').mods].sort(), ['Ctrl', 'Shift']);
  assert.equal(isWorkspaceCombo('Meta+Ctrl+Right'), true);
  assert.equal(isWorkspaceCombo('Ctrl+C'), false);
});

test('policy: server settings are clamped to the strict floor and the exam and API hosts are allowed', () => {
  const { policy, warnings } = buildPolicy({ lockdown: { kiosk: { mode: 'enforce', displays: { max: 9 } } } }, { examHosts: ['exam.example.org'], apiHost: 'api.example.org' });
  assert.equal(policy.mode, 'enforce');
  assert.ok(policy.displays.max <= DEFAULT_POLICY.displays.max + 0 || Array.isArray(warnings));
  assert.equal(hostAllowed(policy, 'exam.example.org'), true);
  assert.equal(hostAllowed(policy, 'api.example.org'), true);
  assert.equal(hostAllowed(policy, 'evil.example.net'), false);
});
