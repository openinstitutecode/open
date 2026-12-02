// PR028 Remote Proctor Intervention Hooks.
// A live proctor can warn, pause, resume, lock, unlock, message or terminate a session. The kiosk keeps an OUTBOUND WebSocket to the
// server (a candidate's laptop is behind NAT, so it cannot listen) and falls back to polling when the socket is down.
// Every command is a signed document (typ "command", Ed25519, pinned key) bound to this session with an expiry and a strictly
// increasing sequence number, so a network attacker cannot forge, replay or reorder interventions.
import { hmacHex } from './crypto.js';
import { sha256Hex, backoffMs } from './util.js';

export const COMMANDS = ['warn', 'message', 'pause', 'resume', 'lock', 'unlock', 'terminate', 'ping', 'refresh_policy'];

export class RemoteControl {
  constructor({ api, keyRing, bus, logger, sessionIdRef, session, policy, wsFactory = (u) => new WebSocket(u), clock = { now: () => Date.now() }, rand = Math.random }) {
    this.api = api;
    this.keyRing = keyRing;
    this.bus = bus;
    this.logger = logger;
    this.sessionIdRef = sessionIdRef;
    this.session = session; // () => { token, signingKey }
    this.policy = policy;
    this.wsFactory = wsFactory;
    this.clock = clock;
    this.rand = rand;
    this.ws = null;
    this.lastSeq = 0;
    this.seen = new Set();
    this.state = { paused: false, locked: false };
    this.timer = null;
    this.poller = null;
    this.attempt = 0;
    this.connected = false;
    this.stopped = true;
    this.handlers = new Map();
  }

  /** Registers the executor for a command. Handlers return a result object that is sent back as the acknowledgement. */
  handle(cmd, fn) {
    this.handlers.set(cmd, fn);
    return this;
  }

  start() {
    if (!this.policy.remote.enabled) return;
    this.stopped = false;
    this.#connect();
    this.poller = setInterval(() => { if (!this.connected) this.poll().catch(() => {}); }, this.policy.remote.pollMs);
    this.poller.unref?.();
  }

  stop() {
    this.stopped = true;
    clearInterval(this.poller);
    clearTimeout(this.timer);
    try { this.ws?.close(1000, 'kiosk closing'); } catch { /* already closed */ }
    this.ws = null;
    this.connected = false;
  }

  #url() {
    return `${this.api.base.replace(/^http/, 'ws')}/v1/live/kiosk/ws`;
  }

  #connect() {
    if (this.stopped) return;
    let ws;
    try {
      ws = this.wsFactory(this.#url());
    } catch {
      return this.#retry();
    }
    this.ws = ws;
    ws.onopen = () => {
      // The first frame authenticates the socket. The signing key never travels; only a proof of it.
      const s = this.session();
      const counter = ++this.api.counter;
      const time = this.api.now();
      const sig = hmacHex(s.signingKey, ['WS', this.sessionIdRef(), counter, time].join('\n'));
      ws.send(JSON.stringify({ t: 'auth', token: s.token, counter, time, sig, lastSeq: this.lastSeq }));
    };
    ws.onmessage = (ev) => this.#onMessage(ev.data).catch(() => {});
    ws.onclose = () => {
      const was = this.connected;
      this.connected = false;
      if (was) this.bus.emit('remote.disconnected', {});
      this.#retry();
    };
    ws.onerror = () => { /* onclose follows */ };
  }

  #retry() {
    if (this.stopped) return;
    clearTimeout(this.timer);
    this.attempt += 1;
    this.timer = setTimeout(() => this.#connect(), Math.max(this.policy.remote.wsReconnectMs, backoffMs(this.attempt, { baseMs: this.policy.remote.wsReconnectMs, capMs: 30000, rand: this.rand })));
    this.timer.unref?.();
  }

  async #onMessage(raw) {
    let m;
    try { m = JSON.parse(String(raw)); } catch { return; }
    if (m.t === 'ready') {
      this.connected = true;
      this.attempt = 0;
      this.bus.emit('remote.connected', {});
      return;
    }
    if (m.t === 'cmd') return this.execute(m.doc, 'ws');
    if (m.t === 'ping') this.ws?.send(JSON.stringify({ t: 'pong', at: this.clock.now() }));
  }

  /** Polling fallback: asks for signed commands newer than the last executed sequence. */
  async poll() {
    const r = await this.api.commands(this.lastSeq);
    for (const doc of r.commands || []) await this.execute(doc, 'poll');
    return (r.commands || []).length;
  }

  /** Verifies and runs one command document. Returns the acknowledgement that was sent. */
  async execute(doc, via) {
    let p;
    try {
      p = this.keyRing.open(doc, { type: 'command' });
    } catch (e) {
      this.logger.append('kiosk_remote_command', { rejected: true, reason: e.code || 'bad_document', via });
      return { ok: false, reason: 'unverified' };
    }
    if (p.sid !== this.sessionIdRef()) return this.#reject(p, 'wrong_session', via);
    if (!COMMANDS.includes(p.cmd)) return this.#reject(p, 'unknown_command', via);
    if (this.seen.has(p.id) || p.seq <= this.lastSeq) return this.#reject(p, 'replayed', via, false);
    this.seen.add(p.id);
    this.lastSeq = p.seq;
    const h = this.handlers.get(p.cmd);
    let result = { ok: true };
    try {
      result = h ? { ok: true, ...(await h(p.params || {}, p)) } : { ok: false, reason: 'no_handler' };
    } catch (e) {
      result = { ok: false, reason: String(e.message).slice(0, 200) };
    }
    if (p.cmd === 'pause') this.state.paused = true;
    if (p.cmd === 'resume') this.state.paused = false;
    if (p.cmd === 'lock') this.state.locked = true;
    if (p.cmd === 'unlock') this.state.locked = false;
    this.logger.append('kiosk_remote_command', { id: p.id, cmd: p.cmd, seq: p.seq, ok: result.ok, via, by: p.by ? sha256Hex(String(p.by)).slice(0, 12) : null });
    const ack = { id: p.id, seq: p.seq, result, at: this.clock.now() };
    try {
      if (via === 'ws' && this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: 'ack', ...ack }));
      else await this.api.ackCommand(p.id, ack);
    } catch { /* the server re-sends unacknowledged commands on reconnect */ }
    return ack;
  }

  #reject(p, reason, via, log = true) {
    if (log) this.logger.append('kiosk_remote_command', { id: p.id, cmd: p.cmd, rejected: true, reason, via });
    return { ok: false, reason };
  }
}
