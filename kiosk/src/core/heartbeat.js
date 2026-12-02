// Tamper-evident heartbeat. Each beat carries a counter and a digest of the kiosk's own state so the server can notice a client
// that keeps beating while its guards have stopped. A missed run of beats is the server's trigger to mark the session disconnected.
import { sha256Hex, canonical } from './util.js';

export class Heartbeat {
  constructor({ api, bus, getState, intervalSec = 10, clock = { now: () => Date.now() } }) {
    this.api = api;
    this.bus = bus;
    this.getState = getState; // () => { guards: {name: running}, head: {seq, hash}, focus: bool }
    this.intervalMs = intervalSec * 1000;
    this.clock = clock;
    this.n = 0;
    this.timer = null;
    this.lastOk = null;
    this.misses = 0;
    this.lastResult = null;
  }

  start() {
    this.stop();
    const tick = () => this.beat().catch(() => {});
    this.timer = setInterval(tick, this.intervalMs);
    this.timer.unref?.();
    return this.beat().catch(() => {});
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async beat() {
    const state = this.getState();
    const body = { counter: ++this.n, kiosk: { guards: state.guards, head: state.head, focus: state.focus, digest: sha256Hex(canonical(state.guards)) } };
    try {
      const r = await this.api.heartbeat(body);
      this.lastOk = this.clock.now();
      this.misses = 0;
      this.lastResult = r;
      this.bus.emit('heartbeat.ok', r);
      return r;
    } catch (e) {
      this.misses += 1;
      this.bus.emit('heartbeat.miss', { misses: this.misses, code: e.code, status: e.status });
      if (e.status === 409 && e.code === 'session_not_live') this.bus.emit('heartbeat.session_over', { code: e.code });
      throw e;
    }
  }
}
