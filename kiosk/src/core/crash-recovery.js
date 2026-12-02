// PR026 Graceful Crash & Reboot Recovery.
// Before the kiosk changes ANY operating-system setting it writes an inverse operation to a journal on disk (atomic write + fsync).
// On a clean exit the journal is emptied. If the machine loses power or the kiosk dies, the next start, or the watchdog, replays the
// journal and puts the computer back as it was. Without this, a candidate could be left without a taskbar or Task Manager.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { run } from './platform.js';
import { uuid } from './util.js';

export class RecoveryJournal {
  constructor(file) {
    this.file = file;
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }

  read() {
    try {
      const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return Array.isArray(j.entries) ? j.entries : [];
    } catch {
      return [];
    }
  }

  #write(entries) {
    const tmp = `${this.file}.${process.pid}.tmp`;
    const fd = fs.openSync(tmp, 'w', 0o600);
    try {
      fs.writeSync(fd, JSON.stringify({ v: 1, pid: process.pid, at: Date.now(), entries }));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, this.file);
  }

  /** Records the way to undo a change. Must be called BEFORE the change is made. */
  record(kind, undo, note = '') {
    const e = { id: uuid(), kind, undo, note, at: Date.now() };
    this.#write([...this.read(), e]);
    return e.id;
  }

  /** Called after an undo has been done. */
  clearEntry(id) {
    this.#write(this.read().filter((e) => e.id !== id));
  }

  clearAll() {
    this.#write([]);
  }

  get pending() {
    return this.read();
  }
}

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
/** Starts a long-running program (the Windows shell) without waiting for it to exit, which `run` would do until its time-out and then kill it. */
function defaultSpawnDetached(file, args) {
  spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: false }).unref();
}

/** Executes journal entries. Each undo is { op, ... } and every op is idempotent, so replaying twice is harmless. */
export class Restorer {
  constructor({ info, native = null, runner = run, spawnDetached = defaultSpawnDetached, shellWaitMs = 500 }) {
    this.info = info;
    this.native = native;
    this.run = runner;
    this.spawnDetached = spawnDetached;
    this.shellWaitMs = shellWaitMs;
  }

  async apply(entry) {
    const u = entry.undo;
    switch (u.op) {
      case 'reg_delete': {
        const r = await this.run('reg', ['delete', u.key, '/v', u.name, '/f']);
        return r.code === 0 || /unable to find/i.test(r.stderr + r.stdout);
      }
      case 'reg_set': {
        const r = await this.run('reg', ['add', u.key, '/v', u.name, '/t', u.type, '/d', String(u.data), '/f']);
        return r.code === 0;
      }
      case 'taskbar_show': {
        if (this.native?.setTaskbarVisible) return !!this.native.setTaskbarVisible(true);
        if (this.info.id !== 'windows') return true;
        // No native addon in this process. Showing the bar again and restoring the work area needs Win32 calls, so the fallback is to let
        // Windows rebuild the shell: restarting Explorer recreates the taskbar and recomputes the work area. It also closes open File Explorer windows,
        // which is acceptable after a crash on an exam machine and far better than leaving the candidate without a taskbar.
        await this.run('taskkill', ['/F', '/IM', 'explorer.exe']).catch(() => ({ code: 1 }));
        // Windows normally restarts the shell by itself within a couple of seconds; only start it if it did not.
        for (let i = 0; i < 6; i++) {
          await sleepMs(this.shellWaitMs);
          const t = await this.run('tasklist', ['/FI', 'IMAGENAME eq explorer.exe', '/NH']).catch(() => ({ stdout: '' }));
          if (/explorer\.exe/i.test(t.stdout)) return true;
        }
        try { this.spawnDetached('explorer.exe', []); } catch { return false; }
        await sleepMs(this.shellWaitMs);
        const t2 = await this.run('tasklist', ['/FI', 'IMAGENAME eq explorer.exe', '/NH']).catch(() => ({ stdout: '' }));
        return /explorer\.exe/i.test(t2.stdout);
      }
      case 'presentation_reset':
        return this.native?.setPresentationOptions ? !!this.native.setPresentationOptions(0) : this.info.id !== 'macos';
      case 'assessment_end':
        return this.native?.endAssessment ? (await this.native.endAssessment(), true) : true;
      case 'clipboard_clear':
        return true; // the kiosk never stores the user's clipboard, so there is nothing to put back
      case 'gesture_restore':
        // Windows gestures are now an ordinary journaled registry value (see WINDOWS_LOCK_VALUES), so this entry only exists in journals written by
        // an older build. Handle it honestly: remove the policy value the old native call wrote, and report failure if that fails.
        if (this.info.id === 'windows') {
          const r = await this.run('reg', ['delete', 'HKCU\\Software\\Policies\\Microsoft\\Windows\\EdgeUI', '/v', 'AllowEdgeSwipe', '/f']);
          return r.code === 0 || /unable to find/i.test(r.stderr + r.stdout);
        }
        return this.native?.setGestureBlocking ? !!this.native.setGestureBlocking(false) : true;
      case 'exec': {
        if (!u.file || !Array.isArray(u.args)) return false;
        return (await this.run(u.file, u.args)).code === 0;
      }
      default:
        return false;
    }
  }
}

export class RecoveryManager {
  constructor({ journal, restorer, logger = null, bus = null, lockFile }) {
    this.journal = journal;
    this.restorer = restorer;
    this.logger = logger;
    this.bus = bus;
    this.lockFile = lockFile;
  }

  /** Called on every start. Returns { crashed, restored: [], failed: [] }. */
  async recover() {
    const entries = this.journal.read();
    const stale = this.#staleLock();
    if (!entries.length && !stale) return { crashed: false, restored: [], failed: [] };
    const restored = [];
    const failed = [];
    for (const e of [...entries].reverse()) { // undo in reverse order of doing
      let ok = false;
      try { ok = await this.restorer.apply(e); } catch { ok = false; }
      if (ok) { restored.push({ kind: e.kind, note: e.note }); this.journal.clearEntry(e.id); } else failed.push({ kind: e.kind, note: e.note });
    }
    this.#releaseLock();
    const result = { crashed: true, restored, failed, staleLock: stale };
    this.bus?.emit('recovery.done', result);
    return result;
  }

  /** Writes the run marker. A marker that survives to the next start, with a dead pid, means the last run did not exit cleanly. */
  markRunning() {
    fs.mkdirSync(path.dirname(this.lockFile), { recursive: true });
    fs.writeFileSync(this.lockFile, JSON.stringify({ pid: process.pid, at: Date.now() }), { mode: 0o600 });
  }

  markClean() {
    this.#releaseLock();
  }

  #staleLock() {
    try {
      const l = JSON.parse(fs.readFileSync(this.lockFile, 'utf8'));
      if (l.pid === process.pid) return false;
      try { process.kill(l.pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; }
    } catch { return false; }
  }

  #releaseLock() {
    try { fs.unlinkSync(this.lockFile); } catch { /* already gone */ }
  }

  /** Called when the exam ends normally. */
  async restoreAll() {
    const entries = this.journal.read();
    const failed = [];
    for (const e of [...entries].reverse()) {
      let ok = false;
      try { ok = await this.restorer.apply(e); } catch { ok = false; }
      if (ok) this.journal.clearEntry(e.id); else failed.push(e.kind);
    }
    return { failed };
  }
}

// ── Windows per-user policy lock, journaled value by value ──────────────────────────────────────────
export const WINDOWS_LOCK_VALUES = [
  { key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System', name: 'DisableTaskMgr', data: 1, note: 'Task Manager' },
  { key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System', name: 'DisableLockWorkstation', data: 1, note: 'Lock screen' },
  { key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System', name: 'DisableChangePassword', data: 1, note: 'Change password' },
  { key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\Explorer', name: 'NoLogoff', data: 1, note: 'Sign out' },
  { key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\Explorer', name: 'NoClose', data: 1, note: 'Shut down' },
  { key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\Explorer', name: 'NoWinKeys', data: 1, note: 'Windows-key shortcuts' },
  { key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\Explorer', name: 'NoTrayContextMenu', data: 1, note: 'Taskbar menu' },
  { key: 'HKCU\\Software\\Policies\\Microsoft\\Windows\\Explorer', name: 'DisableNotificationCenter', data: 1, note: 'Notification centre' },
  { key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', name: 'ShowTaskViewButton', data: 0, note: 'Task View button' },
  { key: 'HKCU\\Software\\Policies\\Microsoft\\Windows\\EdgeUI', name: 'AllowEdgeSwipe', data: 0, note: 'Touch-screen edge swipes' },
  { key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\PrecisionTouchPad', name: 'ThreeFingerSlideEnabled', data: 0, note: 'Three-finger swipe' },
  { key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\PrecisionTouchPad', name: 'FourFingerSlideEnabled', data: 0, note: 'Four-finger swipe' },
  { key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\PrecisionTouchPad', name: 'ThreeFingerTapEnabled', data: 0, note: 'Three-finger tap' },
  { key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\PrecisionTouchPad', name: 'FourFingerTapEnabled', data: 0, note: 'Four-finger tap' },
];

export function parseRegQuery(stdout, name) {
  const m = new RegExp(`^\\s*${name}\\s+(REG_\\w+)\\s+(.*)$`, 'im').exec(stdout);
  if (!m) return null;
  const raw = m[2].trim();
  return { type: m[1], data: m[1] === 'REG_DWORD' ? String(parseInt(raw, 16)) : raw };
}

export class WindowsPolicyLock {
  constructor({ journal, runner = run, values = WINDOWS_LOCK_VALUES }) {
    this.journal = journal;
    this.run = runner;
    this.values = values;
    this.applied = [];
  }

  async apply() {
    const failed = [];
    for (const v of this.values) {
      const q = await this.run('reg', ['query', v.key, '/v', v.name]);
      const prev = q.code === 0 ? parseRegQuery(q.stdout, v.name) : null;
      const undo = prev ? { op: 'reg_set', key: v.key, name: v.name, type: prev.type, data: prev.data } : { op: 'reg_delete', key: v.key, name: v.name };
      const id = this.journal.record('registry', undo, v.note); // the undo is on disk before the change is made
      const r = await this.run('reg', ['add', v.key, '/v', v.name, '/t', 'REG_DWORD', '/d', String(v.data), '/f']);
      if (r.code !== 0) { this.journal.clearEntry(id); failed.push(v.note); } else this.applied.push(id);
    }
    return { applied: this.applied.length, failed };
  }
}
