// PR014 Prohibited Process Scanner. Polls the process table, matches against the blocklist and either closes the application,
// blocks the exam until it is closed, or only flags it, as the policy says. Never touches the kiosk's own process tree, the
// operating system, or approved assistive technology.
import { listProcesses } from './probes.js';
import { norm } from './blocklist.js';
import { run } from './platform.js';

const SYSTEM_NAMES = new Set([
  'system', 'system idle process', 'registry', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'svchost', 'dwm', 'explorer', 'fontdrvhost',
  'launchd', 'kernel_task', 'windowserver', 'loginwindow', 'systemd', 'init', 'kthreadd', 'sshd', 'cron', 'dbus-daemon', 'xorg', 'gnome-shell',
  'taskhostw', 'sihost', 'ctfmon', 'searchhost', 'runtimebroker', 'audiodg', 'spoolsv', 'wudfhost', 'dllhost', 'conhost', 'cfprefsd', 'coreaudiod',
]);

export async function defaultKiller(info, native, proc) {
  if (native?.killProcess) {
    try {
      if (native.killProcess(proc.pid)) return true;
    } catch { /* fall through to the command line */ }
  }
  const r = info.id === 'windows' ? await run('taskkill', ['/PID', String(proc.pid), '/T', '/F']) : await run('kill', ['-9', String(proc.pid)]);
  return r.code === 0;
}

export class ProcessScanner {
  constructor({ info, blocklist, policy, bus, logger, native = null, lister = listProcesses, killer = defaultKiller, ownPid = process.pid, ownParentPid = process.ppid, accessibility = null, clock = { now: () => Date.now() } }) {
    this.info = info;
    this.blocklist = blocklist;
    this.policy = policy;
    this.bus = bus;
    this.logger = logger;
    this.native = native;
    this.lister = lister;
    this.killer = killer;
    this.ownPid = ownPid;
    this.ownParentPid = ownParentPid;
    this.accessibility = accessibility;
    this.clock = clock;
    this.timer = null;
    this.strikes = new Map();
    this.firstSeen = new Map();
    this.blocking = new Set(); // names of prohibited apps still open under action=block
    this.scans = 0;
    this.lastScanAt = null;
    this.running = false;
  }

  start() {
    this.stop();
    this.running = true;
    this.timer = setInterval(() => this.scan().catch((e) => this.bus.emit('scanner.error', { message: String(e.message) })), this.policy.processes.intervalMs);
    this.timer.unref?.();
    return this.scan();
  }

  stop() {
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  status() {
    return { running: this.running, scans: this.scans, lastScanAt: this.lastScanAt, blocking: [...this.blocking], listSize: this.blocklist.entries.length, listVersion: this.blocklist.version };
  }

  #descendants(procs) {
    const mine = new Set([this.ownPid, this.ownParentPid]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const p of procs) if (p.ppid && mine.has(p.ppid) && !mine.has(p.pid)) { mine.add(p.pid); grew = true; }
    }
    return mine;
  }

  /** Processes the scanner must never act on. */
  #protected(p, mine) {
    if (mine.has(p.pid) || p.pid <= 4) return true;
    if (SYSTEM_NAMES.has(norm(p.name))) return true;
    if (this.policy.processes.allow.some((a) => norm(a) === norm(p.name))) return true;
    if (this.accessibility?.isApproved(p)) return true;
    return false;
  }

  async scan() {
    const procs = await this.lister(this.info, { native: this.native });
    this.scans += 1;
    this.lastScanAt = this.clock.now();
    const mine = this.#descendants(procs);
    const extra = new Set(this.policy.processes.extraBlocked.map(norm));
    const found = [];
    for (const p of procs) {
      if (this.#protected(p, mine)) continue;
      const entry = this.blocklist.match(p) || (extra.has(norm(p.name)) ? { id: `policy:${norm(p.name)}`, category: 'policy', severity: 'high' } : null);
      if (entry) found.push({ proc: p, entry });
    }
    const seenNow = new Set();
    for (const f of found) {
      const key = `${f.entry.id}:${norm(f.proc.name)}`;
      seenNow.add(key);
      await this.#handle(f, key);
    }
    for (const k of [...this.strikes.keys()]) if (!seenNow.has(k)) { this.strikes.delete(k); this.firstSeen.delete(k); }
    // Anything not merely flagged keeps the exam blocked while it is still running (a terminate that failed escalates to a block).
    const stillBlocking = new Set(found.filter((f) => this.#action(f.entry) !== 'flag').map((f) => norm(f.proc.name)));
    for (const n of [...this.blocking]) if (!stillBlocking.has(n)) { this.blocking.delete(n); this.bus.emit('scanner.cleared', { name: n }); }
    return found.map((f) => ({ name: f.proc.name, pid: f.proc.pid, id: f.entry.id, category: f.entry.category }));
  }

  #action(entry) {
    if (this.policy.mode === 'monitor') return 'flag';
    return entry.defaultAction === 'flag' ? 'flag' : this.policy.processes.action;
  }

  async #handle({ proc, entry }, key) {
    const action = this.#action(entry);
    const strikes = (this.strikes.get(key) || 0) + 1;
    this.strikes.set(key, strikes);
    if (!this.firstSeen.has(key)) this.firstSeen.set(key, this.clock.now());
    const grace = this.policy.processes.graceMs;
    if (grace && this.clock.now() - this.firstSeen.get(key) < grace) return;
    const detail = { name: proc.name, pid: proc.pid, path: proc.path || undefined, entry: entry.id, category: entry.category, action, strikes };
    if (action === 'terminate') {
      const ok = await this.killer(this.info, this.native, proc).catch(() => false);
      this.logger.append('kiosk_process_blocked', { ...detail, closed: ok }, { throttleKey: `proc:${key}:${ok}` });
      if (!ok) { this.blocking.add(norm(proc.name)); this.bus.emit('scanner.blocking', { name: proc.name, entry: entry.id }); }
    } else if (action === 'block') {
      this.blocking.add(norm(proc.name));
      this.logger.append('kiosk_process_blocked', { ...detail, closed: false }, { throttleKey: `proc:${key}` });
      this.bus.emit('scanner.blocking', { name: proc.name, entry: entry.id });
    } else if (strikes >= this.policy.processes.strikesBeforeFlag) {
      this.logger.append('kiosk_process_blocked', { ...detail, closed: false, flagOnly: true }, { throttleKey: `proc:${key}` });
    }
  }
}
