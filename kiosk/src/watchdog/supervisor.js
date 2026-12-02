// Starts and supervises the watchdog from inside the kiosk. If the watchdog itself is killed, the kiosk notices (the socket closes),
// records kiosk_watchdog_lost and starts a new one, so removing the safety net is both visible and temporary.
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WatchdogLink } from './watchdog-core.js';

export class WatchdogSupervisor {
  constructor({ dataDir, execPath = process.execPath, scriptPath = fileURLToPath(new URL('./watchdog.js', import.meta.url)), bus, logger, policy, getCredentials, apiBase, instanceId, relaunch = null, spawnFn = spawn, platformId = process.platform }) {
    this.dataDir = dataDir;
    this.execPath = execPath;
    this.scriptPath = scriptPath;
    this.bus = bus;
    this.logger = logger;
    this.policy = policy;
    this.getCredentials = getCredentials;
    this.apiBase = apiBase;
    this.instanceId = instanceId;
    this.relaunch = relaunch;
    this.spawn = spawnFn;
    this.platformId = platformId;
    this.link = null;
    this.child = null;
    this.restarts = 0;
    this.stopped = true;
    this.secret = crypto.randomBytes(32).toString('hex');
  }

  get sockPath() {
    const id = crypto.createHash('sha256').update(this.dataDir + this.instanceId).digest('hex').slice(0, 12);
    return this.platformId === 'win32' ? `\\\\.\\pipe\\measur-wd-${id}` : path.join(this.dataDir, `wd-${id}.sock`);
  }

  async start() {
    this.stopped = false;
    const c = this.getCredentials();
    const cfg = {
      sockPath: this.sockPath, secret: this.secret, parentPid: process.pid, intervalMs: this.policy.watchdog.intervalMs, missedBeats: this.policy.watchdog.missedBeats,
      apiBase: this.apiBase, token: c.token, signingKey: c.signingKey, counterBase: c.counter || 0, instanceId: this.instanceId,
      journalFile: path.join(this.dataDir, 'recovery.json'), relaunch: this.relaunch,
    };
    this.child = this.spawn(this.execPath, [this.scriptPath], { detached: true, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true });
    this.child.stdin.end(JSON.stringify(cfg) + '\n');
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('watchdog did not start')), 8000);
      this.child.stdout.once('data', () => { clearTimeout(t); resolve(); });
      this.child.once('error', (e) => { clearTimeout(t); reject(e); });
    });
    this.child.unref();
    this.link = new WatchdogLink({ sockPath: this.sockPath, secret: this.secret, intervalMs: this.policy.watchdog.intervalMs, onLost: (why) => this.#lost(why) });
    await this.link.open();
    this.logger.append('kiosk_watchdog_started', { restarts: this.restarts });
    this.bus.emit('watchdog.started', {});
  }

  #lost(why) {
    if (this.stopped) return;
    this.logger.append('kiosk_watchdog_lost', { why, restarts: this.restarts });
    this.bus.emit('watchdog.lost', { why });
    if (this.restarts < 5) {
      this.restarts += 1;
      this.start().catch(() => this.bus.emit('watchdog.restart_failed', {}));
    }
  }

  alive() {
    return !!this.link && !this.link.sock?.destroyed;
  }

  async stopClean() {
    this.stopped = true;
    const ok = await this.link?.announceCleanExit();
    this.link?.close();
    return !!ok;
  }
}
