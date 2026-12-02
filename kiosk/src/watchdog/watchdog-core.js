// PR015 Companion Watchdog Service (logic). The watchdog is a separate OS process so killing the exam window does not kill it.
// It listens on a private local socket for beats from the kiosk. If the kiosk dies, or stops beating, without first announcing a
// clean exit (an HMAC proof only the kiosk and the watchdog can make), it tells the server at once, undoes the kiosk's changes to
// the operating system (the recovery journal), and may relaunch the kiosk so the candidate can resume.
import net from 'node:net';
import { hmacHex, safeEqual } from '../core/crypto.js';

export class Watchdog {
  constructor({ sockPath, secret, parentPid, intervalMs = 2000, missedBeats = 3, onAlert, onRestore, onRelaunch = null, pidAlive = defaultPidAlive, now = Date.now, log = () => {} }) {
    this.sockPath = sockPath;
    this.secret = secret;
    this.parentPid = parentPid;
    this.intervalMs = intervalMs;
    this.missedBeats = missedBeats;
    this.onAlert = onAlert;
    this.onRestore = onRestore;
    this.onRelaunch = onRelaunch;
    this.pidAlive = pidAlive;
    this.now = now;
    this.log = log;
    this.lastBeat = now();
    this.lastN = 0;
    this.clean = false;
    this.fired = false;
    this.server = null;
    this.timer = null;
    this.conn = null;
  }

  start() {
    return new Promise((resolve, reject) => {
      this.server = net.createServer((c) => this.#accept(c));
      this.server.on('error', reject);
      this.server.listen(this.sockPath, () => {
        this.timer = setInterval(() => this.#tick(), Math.max(250, Math.floor(this.intervalMs / 2)));
        resolve();
      });
    });
  }

  stop() {
    clearInterval(this.timer);
    try { this.conn?.destroy(); } catch { /* closed */ }
    return new Promise((r) => (this.server ? this.server.close(() => r()) : r()));
  }

  #accept(c) {
    this.conn?.destroy();
    this.conn = c;
    let buf = '';
    c.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        this.#message(line, c);
      }
    });
    c.on('close', () => {
      if (this.conn === c) this.conn = null;
      if (!this.clean) this.#tick(true); // a dropped connection is checked at once rather than waiting for missed beats
    });
    c.on('error', () => {});
  }

  #message(line, c) {
    let m;
    try { m = JSON.parse(line); } catch { return; }
    if (m.t === 'beat' && Number.isInteger(m.n) && m.n > this.lastN) {
      this.lastN = m.n;
      this.lastBeat = this.now();
      c.write(JSON.stringify({ t: 'ack', n: m.n }) + '\n');
    } else if (m.t === 'clean' && typeof m.proof === 'string') {
      if (safeEqual(hmacHex(this.secret, `clean|${this.lastN}`), m.proof) || safeEqual(hmacHex(this.secret, 'clean'), m.proof)) {
        this.clean = true;
        c.write(JSON.stringify({ t: 'bye' }) + '\n');
      }
    }
  }

  async #tick(immediate = false) {
    if (this.clean || this.fired) return;
    const silentMs = this.now() - this.lastBeat;
    const dead = !this.pidAlive(this.parentPid);
    if (dead || silentMs > this.intervalMs * this.missedBeats || (immediate && dead)) await this.#fire(dead ? 'process_gone' : 'beats_missed', silentMs);
  }

  async #fire(reason, silentMs) {
    this.fired = true;
    this.log(`kiosk stopped without a clean exit (${reason}, silent ${silentMs} ms)`);
    const out = { reason, silentMs, at: this.now() };
    try { out.alert = await this.onAlert({ reason, silentMs }); } catch (e) { out.alertError = String(e.message); }
    try { out.restore = await this.onRestore(); } catch (e) { out.restoreError = String(e.message); }
    if (this.onRelaunch) { try { out.relaunch = await this.onRelaunch(); } catch (e) { out.relaunchError = String(e.message); } }
    this.result = out;
    return out;
  }
}

/** Environment for the kiosk the watchdog relaunches: the watchdog itself runs with ELECTRON_RUN_AS_NODE=1, which must not be inherited. */
export function relaunchEnv(env = process.env) {
  const out = { ...env };
  delete out.ELECTRON_RUN_AS_NODE;
  return out;
}

export function defaultPidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

/** Client side, used by the kiosk: connects, beats on a timer, and can announce a clean exit. */
export class WatchdogLink {
  constructor({ sockPath, secret, intervalMs = 2000, onLost = () => {}, connect = (p) => net.createConnection(p) }) {
    this.sockPath = sockPath;
    this.secret = secret;
    this.intervalMs = intervalMs;
    this.onLost = onLost;
    this.connect = connect;
    this.n = 0;
    this.timer = null;
    this.sock = null;
    this.acked = 0;
    this.closing = false;
  }

  open(retries = 20) {
    return new Promise((resolve, reject) => {
      const tryOnce = (left) => {
        const s = this.connect(this.sockPath);
        s.once('connect', () => {
          this.sock = s;
          let buf = '';
          s.on('data', (d) => {
            buf += d;
            for (const l of buf.split('\n')) if (l.includes('"ack"')) this.acked = Math.max(this.acked, JSON.parse(l).n || 0);
            buf = buf.slice(buf.lastIndexOf('\n') + 1);
          });
          s.on('close', () => { clearInterval(this.timer); if (!this.closing) this.onLost('socket_closed'); });
          s.on('error', () => {});
          this.timer = setInterval(() => this.beat(), this.intervalMs);
          this.timer.unref?.();
          this.beat();
          resolve();
        });
        s.once('error', (e) => {
          if (left <= 0) reject(e);
          else setTimeout(() => tryOnce(left - 1), 150);
        });
      };
      tryOnce(retries);
    });
  }

  beat() {
    if (!this.sock || this.sock.destroyed) return false;
    this.sock.write(JSON.stringify({ t: 'beat', n: ++this.n }) + '\n');
    if (this.n - this.acked > 5) this.onLost('no_ack');
    return true;
  }

  /** Tells the watchdog the exit is legitimate. Must be called BEFORE the process quits. */
  async announceCleanExit() {
    this.closing = true;
    clearInterval(this.timer);
    if (!this.sock || this.sock.destroyed) return false;
    this.sock.write(JSON.stringify({ t: 'clean', proof: hmacHex(this.secret, `clean|${this.n}`) }) + '\n');
    await new Promise((r) => { this.sock.once('close', r); setTimeout(r, 1500); });
    return true;
  }

  close() {
    this.closing = true;
    clearInterval(this.timer);
    try { this.sock?.destroy(); } catch { /* closed */ }
  }
}
