// HTTP client for the MEASUR proctoring service. Pre-session calls (handshake, preflight, start) are authenticated by the launch
// token and kiosk ticket. In-session calls carry the session token and are signed exactly as the server's replay protection expects:
// HMAC-SHA256(signingKey, METHOD \n path-with-query \n counter \n time \n sha256(body)). Time comes from the server-corrected clock.
import { hmacHex } from './crypto.js';
import { sha256Hex, KioskError, sleep, backoffMs } from './util.js';

export class ApiError extends KioskError {
  constructor(status, code, message, body) {
    super(code || `http_${status}`, message || `HTTP ${status}`, body);
    this.name = 'ApiError';
    this.status = status;
  }
  get retryable() {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
  get network() {
    return this.status === 0;
  }
}

export class ApiClient {
  constructor({ base, fetchImpl = globalThis.fetch, now = () => Date.now(), timeoutMs = 10000, userAgent = 'MeasurKiosk', persist = null, onSessionExpired = null }) {
    this.base = base.replace(/\/$/, '');
    this.fetch = fetchImpl;
    this.rawNow = now;
    this.timeoutMs = timeoutMs;
    this.userAgent = userAgent;
    this.persist = persist; // { load(): number, save(n) } keeps the request counter monotonic across restarts
    this.onSessionExpired = onSessionExpired;
    this.session = null;
    this.counter = persist?.load?.() || 0;
    this.offsets = [];
  }

  /** Local clock corrected by the median of the last offsets observed against the server. */
  now() {
    return this.rawNow() + this.offsetMs;
  }

  get offsetMs() {
    if (!this.offsets.length) return 0;
    const s = [...this.offsets].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  }

  #observe(serverTime, sentAt, receivedAt) {
    if (!Number.isFinite(serverTime)) return;
    const mid = (sentAt + receivedAt) / 2;
    this.offsets.push(serverTime - mid);
    if (this.offsets.length > 9) this.offsets.shift();
  }

  setSession(s) {
    this.session = s ? { token: s.token, signingKey: s.signingKey, expiresAt: s.expiresAt ?? null } : null;
  }

  async #send(method, path, { body, headers = {}, signed = false, timeoutMs = this.timeoutMs } = {}) {
    const payload = body === undefined ? '' : JSON.stringify(body);
    const h = { accept: 'application/json', 'user-agent': this.userAgent, ...headers };
    if (payload) h['content-type'] = 'application/json';
    if (signed) {
      if (!this.session) throw new ApiError(0, 'no_session', 'No active session');
      h['x-session-token'] = this.session.token;
      if (method !== 'GET') {
        const counter = ++this.counter;
        this.persist?.save?.(counter);
        const time = this.now();
        h['x-proctor-counter'] = String(counter);
        h['x-proctor-time'] = String(time);
        h['x-proctor-sig'] = hmacHex(this.session.signingKey, [method, path, counter, time, sha256Hex(payload)].join('\n'));
      }
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    const sentAt = this.rawNow();
    let res;
    try {
      res = await this.fetch(this.base + path, { method, headers: h, body: method === 'GET' ? undefined : payload, signal: ctl.signal });
    } catch (e) {
      throw new ApiError(0, e.name === 'AbortError' ? 'timeout' : 'network', e.name === 'AbortError' ? 'Request timed out' : `Network error: ${e.message}`);
    } finally {
      clearTimeout(timer);
    }
    const receivedAt = this.rawNow();
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch { /* non-JSON body */ }
    if (json && typeof json.serverTime === 'number') this.#observe(json.serverTime, sentAt, receivedAt);
    const dateHdr = res.headers?.get?.('date');
    if (!json?.serverTime && dateHdr) this.#observe(Date.parse(dateHdr) + 500, sentAt, receivedAt); // header has 1 s resolution
    if (!res.ok) {
      const e = new ApiError(res.status, json?.error?.code, json?.error?.message || res.statusText, json);
      if (signed && res.status === 401 && ['session_token_expired', 'session_token_revoked', 'bad_session_token'].includes(e.code)) e.sessionExpired = true;
      throw e;
    }
    return json ?? {};
  }

  /** Retries network errors, 429 and 5xx with jittered backoff. Only used for idempotent calls and calls the server dedupes by key. */
  async #retry(fn, { retries = 3, baseMs = 400 } = {}) {
    let last;
    for (let i = 0; i <= retries; i++) {
      try {
        return await fn();
      } catch (e) {
        last = e;
        if (!(e instanceof ApiError) || !e.retryable || i === retries) throw e;
        await sleep(backoffMs(i, { baseMs, capMs: 8000 }));
      }
    }
    throw last;
  }

  async signedRequest(method, path, body, opts = {}) {
    try {
      return await this.#send(method, path, { body, signed: true, ...opts });
    } catch (e) {
      if (e.sessionExpired && this.onSessionExpired && !opts.noRenew) {
        const ok = await this.onSessionExpired();
        if (ok) return this.#send(method, path, { body, signed: true, ...opts });
      }
      throw e;
    }
  }

  get(path, opts) {
    return this.signedRequest('GET', path, undefined, opts);
  }
  post(path, body = {}, opts) {
    return this.signedRequest('POST', path, body, opts);
  }

  // ── pre-session calls
  handshake({ launchToken, instance }) {
    return this.#retry(() => this.#send('POST', '/v1/kiosk/handshake', { body: { launchToken, instance } }), { retries: 2 });
  }
  preflight({ ticket, report }) {
    return this.#send('POST', '/v1/kiosk/preflight', { body: { ticket, report } });
  }
  start({ ticket, traits }) {
    return this.#send('POST', '/v1/kiosk/start', { body: { ticket, traits } });
  }
  renew({ sessionId, instanceId, proof }) {
    return this.#send('POST', '/v1/kiosk/renew', { body: { sessionId, instanceId, proof } });
  }
  publicGet(path) {
    return this.#retry(() => this.#send('GET', path), { retries: 2 });
  }

  // ── in-session calls
  heartbeat(body) {
    return this.post('/v1/live/heartbeat', body, { timeoutMs: 6000 });
  }
  postEvents(batch) {
    return this.post('/v1/live/kiosk/events', batch, { timeoutMs: 15000 });
  }
  exitRequest(body) {
    return this.post('/v1/live/kiosk/exit-request', body);
  }
  exitPin(body) {
    return this.post('/v1/live/kiosk/exit-pin', body);
  }
  commands(after) {
    return this.get(`/v1/live/kiosk/commands?after=${encodeURIComponent(after)}`, { timeoutMs: 8000 });
  }
  ackCommand(id, body) {
    return this.post(`/v1/live/kiosk/commands/${encodeURIComponent(id)}/ack`, body);
  }
  blocklist(since) {
    return this.get(`/v1/live/kiosk/blocklist?since=${encodeURIComponent(since)}`);
  }
  watchdogAlert(body) {
    return this.post('/v1/live/kiosk/watchdog', body, { noRenew: true });
  }
  updateManifest({ platform, arch, version }) {
    return this.publicGet(`/v1/kiosk/updates/manifest?platform=${encodeURIComponent(platform)}&arch=${encodeURIComponent(arch)}&version=${encodeURIComponent(version)}`);
  }
}
