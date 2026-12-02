import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Blocklist, BUILTIN_ENTRIES } from '../src/core/blocklist.js';
import { ProcessScanner } from '../src/core/process-scanner.js';
import { buildManifest, verifyManifest, manifestDigest, antiDebugFindings } from '../src/core/integrity.js';
import { buildPolicy } from '../src/core/policy.js';
import { Bus } from '../src/core/bus.js';

const mkScanner = (procs, over = {}) => {
  const { policy } = buildPolicy(over.server || {});
  const logs = [];
  const bus = new Bus();
  const events = [];
  bus.on('scanner.blocking', (e) => events.push(['blocking', e.name]));
  bus.on('scanner.cleared', (e) => events.push(['cleared', e.name]));
  const killed = [];
  const state = { procs };
  const s = new ProcessScanner({
    info: { id: 'windows' }, blocklist: over.blocklist || new Blocklist(), policy, bus, logger: { append: (t, p) => logs.push([t, p]) },
    lister: async () => state.procs, killer: async (_i, _n, p) => { killed.push(p.pid); return over.killOk ?? true; },
    ownPid: 100, ownParentPid: 99, clock: { now: () => 0 },
  });
  return { s, logs, events, killed, state, policy };
};

test('blocklist matches by name, .exe suffix, path glob and macOS bundle; allow list wins', () => {
  const b = new Blocklist();
  assert.equal(b.match({ name: 'TeamViewer.exe' }).id, 'teamviewer');
  assert.equal(b.match({ name: 'AnyDesk' }).category, 'remote_desktop');
  assert.equal(b.match({ name: 'calc.exe' }), null);
  assert.equal(new Blocklist({ os: 'macos' }).match({ name: 'x', path: '/Applications/AnyDesk.app/Contents/MacOS/x' })?.id, 'anydesk');
  b.applySigned({ version: 1, allow: ['teamviewer'] });
  assert.equal(b.match({ name: 'teamviewer.exe' }), null);
});

test('signed blocklist: older versions ignored, entries added, removals honoured, malformed entries dropped', () => {
  const b = new Blocklist();
  assert.equal(b.applySigned({ version: 3, entries: [{ id: 'custom', names: ['cheatbuddy'], category: 'ai_overlay', severity: 'critical' }, { id: 'bad' }], remove: ['anydesk'] }).applied, true);
  assert.equal(b.version, 3);
  assert.equal(b.match({ name: 'CheatBuddy.exe' }).id, 'custom');
  assert.equal(b.match({ name: 'anydesk' }), null);
  assert.equal(b.applySigned({ version: 2, entries: [] }).applied, false);
  assert.equal(b.applySigned({ version: 3 }).applied, false);
  assert.ok(BUILTIN_ENTRIES.length > 20);
});

test('scanner terminates a prohibited app, never touches its own tree, system processes or allow-listed apps', async () => {
  const f = mkScanner([
    { pid: 500, ppid: 1, name: 'AnyDesk.exe' },
    { pid: 101, ppid: 100, name: 'anydesk.exe' }, // a child of the kiosk: protected even though the name matches
    { pid: 4, ppid: 0, name: 'System' },
    { pid: 600, ppid: 1, name: 'svchost.exe' },
    { pid: 700, ppid: 1, name: 'notepad.exe' },
  ], { server: { processes: { action: 'terminate' } } });
  const found = await f.s.scan();
  assert.deepEqual(found.map((x) => x.pid), [500]);
  assert.deepEqual(f.killed, [500]);
  assert.equal(f.logs[0][0], 'kiosk_process_blocked');
  assert.equal(f.logs[0][1].closed, true);
});

test('action=block keeps the exam blocked until the app closes, then clears', async () => {
  const f = mkScanner([{ pid: 500, ppid: 1, name: 'obs64.exe' }], { server: { lockdown: { kiosk: { processes: { action: 'block' } } } } });
  await f.s.scan();
  assert.deepEqual(f.s.status().blocking, ['obs64']);
  assert.deepEqual(f.events[0], ['blocking', 'obs64.exe']);
  f.state.procs = [];
  await f.s.scan();
  assert.deepEqual(f.s.status().blocking, []);
  assert.deepEqual(f.events.at(-1), ['cleared', 'obs64']);
});

test('failed kill escalates to blocking; policy extraBlocked names are honoured', async () => {
  const f = mkScanner([{ pid: 9, ppid: 1, name: 'mytool.exe' }], { killOk: false, server: { lockdown: { kiosk: { processes: { action: 'terminate' } }, prohibitedApps: ['mytool'] } } });
  await f.s.scan();
  assert.ok(f.s.status().blocking.includes('mytool'));
  assert.equal(f.logs[0][1].closed, false);
});

test('integrity manifest detects a changed, missing and extra file', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kiosk-int-'));
  fs.mkdirSync(path.join(root, 'src/a'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/main.js'), 'console.log(1)');
  fs.writeFileSync(path.join(root, 'src/a/b.js'), 'export {}');
  const m = await buildManifest(root, { version: '1.0.0' });
  assert.deepEqual(Object.keys(m.files).sort(), ['src/a/b.js', 'src/main.js']);
  assert.equal((await verifyManifest(root, m, { codeDirs: ['src'] })).ok, true);
  const d0 = manifestDigest(m);
  fs.writeFileSync(path.join(root, 'src/main.js'), 'console.log(2)');
  fs.unlinkSync(path.join(root, 'src/a/b.js'));
  fs.writeFileSync(path.join(root, 'src/evil.js'), 'x');
  const r = await verifyManifest(root, m, { codeDirs: ['src'] });
  assert.deepEqual([r.changed, r.missing, r.extra], [['src/main.js'], ['src/a/b.js'], ['src/evil.js']]);
  assert.equal(r.ok, false);
  assert.equal(manifestDigest(m), d0);
  fs.rmSync(root, { recursive: true, force: true });
});

test('anti-debug findings flag inspector flags, env hooks and tracers; a clean process has none', () => {
  const clean = antiDebugFindings({ execArgv: [], argv: ['node'], env: {}, inspectorUrl: undefined, tracerPid: 0, platform: 'linux' });
  assert.deepEqual(clean, []);
  const dirty = antiDebugFindings({ execArgv: ['--inspect=9229'], argv: ['x', '--remote-debugging-port=9222'], env: { NODE_OPTIONS: '--require /tmp/hook.js' }, inspectorUrl: 'ws://127.0.0.1:9229/x', tracerPid: 4242, platform: 'linux' });
  assert.ok(dirty.length >= 3, JSON.stringify(dirty));
});
