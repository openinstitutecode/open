// Windows recovery paths (batch K1d). These run on any OS: the registry, tasklist and Explorer are replaced by fakes, so what is pinned here is
// the decision logic, not Windows itself (see UNTESTED-WINDOWS.md for what still needs a real machine).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RecoveryJournal, Restorer, WindowsPolicyLock, WINDOWS_LOCK_VALUES } from '../src/core/crash-recovery.js';
import { WorkspaceGuard } from '../src/main/workspace-guard.js';
import { fakeNative } from '../src/main/native-bridge.js';
import { relaunchEnv } from '../src/watchdog/watchdog-core.js';
import { IntegrityGuard } from '../src/core/integrity.js';
import { UsbMonitor } from '../src/core/usb-monitor.js';
import { DEFAULT_POLICY } from '../src/core/policy.js';
const buildPolicy = () => structuredClone(DEFAULT_POLICY);
import { Bus } from '../src/core/bus.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kiosk-win-'));
const win = { id: 'windows' };

test('watchdog restorer without the native addon still brings the taskbar back on Windows (restarts the shell only if it does not come back by itself)', async () => {
  const calls = [];
  let explorerUp = false;
  const runner = async (file, args) => {
    calls.push([file, ...args]);
    if (file === 'taskkill') return { code: 0, stdout: '', stderr: '' };
    if (file === 'tasklist') return { code: 0, stdout: explorerUp ? 'explorer.exe  4242 Console' : 'INFO: No tasks are running', stderr: '' };
    return { code: 0, stdout: '', stderr: '' };
  };
  const spawned = [];
  const r = new Restorer({ info: win, native: null, runner, shellWaitMs: 1, spawnDetached: (f) => { spawned.push(f); explorerUp = true; } });
  assert.equal(await r.apply({ undo: { op: 'taskbar_show' } }), true);
  assert.deepEqual(spawned, ['explorer.exe']);
  assert.ok(calls.some((c) => c[0] === 'taskkill' && c.includes('explorer.exe')));
  // Windows restarted the shell itself: nothing is spawned.
  explorerUp = true; spawned.length = 0;
  assert.equal(await r.apply({ undo: { op: 'taskbar_show' } }), true);
  assert.deepEqual(spawned, []);
});

test('taskbar_show uses the native addon when present, and does nothing (successfully) on other platforms', async () => {
  const n = fakeNative();
  assert.equal(await new Restorer({ info: win, native: n }).apply({ undo: { op: 'taskbar_show' } }), true);
  assert.equal(n.calls.filter((c) => c.name === 'setTaskbarVisible' && c.args[0] === true).length, 1);
  assert.equal(await new Restorer({ info: { id: 'linux' }, native: null }).apply({ undo: { op: 'taskbar_show' } }), true);
});

test('a failed shell restart is reported as a failed undo so the journal entry is kept for the next attempt', async () => {
  const runner = async () => ({ code: 0, stdout: 'INFO: No tasks are running', stderr: '' });
  const r = new Restorer({ info: win, native: null, runner, shellWaitMs: 1, spawnDetached: () => { throw new Error('boom'); } });
  assert.equal(await r.apply({ undo: { op: 'taskbar_show' } }), false);
});

test('legacy gesture_restore entry deletes the policy value on Windows and is not reported as done when that fails', async () => {
  const seen = [];
  const ok = new Restorer({ info: win, runner: async (f, a) => { seen.push([f, ...a]); return { code: 0, stdout: '', stderr: '' }; } });
  assert.equal(await ok.apply({ undo: { op: 'gesture_restore' } }), true);
  assert.deepEqual(seen[0].slice(0, 5), ['reg', 'delete', 'HKCU\\Software\\Policies\\Microsoft\\Windows\\EdgeUI', '/v', 'AllowEdgeSwipe']);
  const bad = new Restorer({ info: win, runner: async () => ({ code: 1, stdout: '', stderr: 'ERROR: Access is denied.' }) });
  assert.equal(await bad.apply({ undo: { op: 'gesture_restore' } }), false);
  const gone = new Restorer({ info: win, runner: async () => ({ code: 1, stdout: '', stderr: 'ERROR: The system was unable to find the specified registry key or value.' }) });
  assert.equal(await gone.apply({ undo: { op: 'gesture_restore' } }), true);
});

test('edge swipes are part of the journaled registry lock: the previous value is written to disk BEFORE the change, and undone from the journal', async () => {
  assert.ok(WINDOWS_LOCK_VALUES.some((v) => v.name === 'AllowEdgeSwipe' && v.data === 0));
  const dir = tmp();
  const journal = new RecoveryJournal(path.join(dir, 'j.json'));
  const store = { 'HKCU\\Software\\Policies\\Microsoft\\Windows\\EdgeUI|AllowEdgeSwipe': { type: 'REG_DWORD', data: 1 } };
  let journalAtFirstAdd = null;
  const runner = async (file, args) => {
    const key = `${args[1]}|${args[3]}`;
    if (args[0] === 'query') {
      const v = store[key];
      return v ? { code: 0, stdout: `\n${args[1]}\n    ${args[3]}    ${v.type}    0x${Number(v.data).toString(16)}\n`, stderr: '' } : { code: 1, stdout: '', stderr: 'not found' };
    }
    if (args[0] === 'add') { journalAtFirstAdd ??= journal.read().length; store[key] = { type: 'REG_DWORD', data: Number(args[args.indexOf('/d') + 1]) }; return { code: 0, stdout: '', stderr: '' }; }
    if (args[0] === 'delete') { delete store[`${args[1]}|${args[3]}`]; return { code: 0, stdout: '', stderr: '' }; }
    return { code: 0, stdout: '', stderr: '' };
  };
  const only = WINDOWS_LOCK_VALUES.filter((v) => v.name === 'AllowEdgeSwipe');
  const lock = new WindowsPolicyLock({ journal, runner, values: only });
  assert.deepEqual(await lock.apply(), { applied: 1, failed: [] });
  assert.equal(journalAtFirstAdd, 1, 'undo was on disk before the registry write');
  assert.equal(store['HKCU\\Software\\Policies\\Microsoft\\Windows\\EdgeUI|AllowEdgeSwipe'].data, 0);
  // A watchdog process with no native addon replays the journal.
  const wd = new Restorer({ info: win, runner });
  for (const e of journal.read().reverse()) assert.equal(await wd.apply(e), true);
  assert.equal(store['HKCU\\Software\\Policies\\Microsoft\\Windows\\EdgeUI|AllowEdgeSwipe'].data, 1, 'the administrator\'s own earlier value is back');
});

test('workspace guard: on Windows gestures are NOT also switched through the native call; on macOS they are', async () => {
  const mk = (id) => {
    const native = fakeNative();
    const policy = buildPolicy();
    policy.workspace.blockSwitching = true; policy.workspace.blockGestures = true;
    const journal = new RecoveryJournal(path.join(tmp(), 'j.json'));
    const g = new WorkspaceGuard({ info: { id }, native, policy, bus: new Bus(), logger: { append() {} }, journal, runner: async () => ({ code: 0, stdout: '', stderr: '' }) });
    return { g, native };
  };
  const w = mk('windows'); await w.g.start(); await w.g.stop();
  assert.equal(w.native.calls.filter((c) => c.name === 'setGestureBlocking').length, 0);
  const m = mk('macos'); await m.g.start();
  assert.equal(m.native.calls.filter((c) => c.name === 'setGestureBlocking').length, 1);
});

test('relaunch environment drops ELECTRON_RUN_AS_NODE and keeps everything else', () => {
  const e = relaunchEnv({ ELECTRON_RUN_AS_NODE: '1', PATH: 'x', APPDATA: 'y' });
  assert.deepEqual(e, { PATH: 'x', APPDATA: 'y' });
});

test('module scan: validly signed libraries (catalog-signed Windows files, vendor drivers) are accepted; unsigned foreign ones are the finding', async () => {
  const policy = buildPolicy();
  const mods = [
    { path: 'C:\\Windows\\System32\\kernel32.dll', signer: 'Microsoft Windows', systemSigned: true, valid: true },
    { path: 'C:\\Windows\\System32\\DriverStore\\FileRepository\\nv\\nvoglv64.dll', signer: 'NVIDIA Corporation', systemSigned: false, valid: true },
    { path: 'C:\\Users\\cand\\AppData\\Local\\Temp\\inject.dll', signer: '', systemSigned: false, valid: false },
    { path: path.join(path.resolve('kiosk-root'), 'native', 'Release', 'measur_native.node'), signer: '', systemSigned: false, valid: false },
  ];
  const g = new IntegrityGuard({ policy, bus: new Bus(), logger: { append() {} }, native: { listModules: () => mods }, root: path.resolve('kiosk-root'), env: {} });
  const r = await g.runLight();
  const f = r.findings.find((x) => x.kind === 'foreign_module');
  assert.ok(f);
  assert.deepEqual(f.modules, ['C:\\Users\\cand\\AppData\\Local\\Temp\\inject.dll']);
});

test('usb monitor keeps polling when the native watcher cannot be registered', async () => {
  const policy = buildPolicy();
  let lists = 0;
  const m = new UsbMonitor({ info: win, policy, bus: new Bus(), logger: { append() {} }, native: { watchUsb: () => { throw new Error('USB device notifications could not be registered'); } }, lister: async () => { lists++; return []; }, pollMs: 500 });
  const r = await m.start();
  assert.equal(r.baseline, 0);
  assert.equal(m.unwatch, null);
  assert.ok(m.timer, 'polling timer is running');
  m.stop();
  assert.ok(lists >= 1);
});
