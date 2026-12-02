// PR018 System Clock & Timezone Verification.
// SNTP (RFC 4330) over UDP gives the computer clock's offset from network time; an HTTPS Date header is the fallback when UDP 123 is
// blocked. ClockGuard watches for three manipulations: a clock that disagrees with network time, a time-zone change mid-exam, and
// a wall-clock jump that the monotonic clock did not see (the clock was set while the exam was running).
import dgram from 'node:dgram';
import { KioskError } from './util.js';

const NTP_EPOCH_OFFSET_MS = 2208988800000; // 1900-01-01 to 1970-01-01

export function buildNtpRequest(nowMs = Date.now()) {
  const b = Buffer.alloc(48);
  b[0] = 0x23; // LI=0, VN=4, Mode=3 (client)
  const t = nowMs + NTP_EPOCH_OFFSET_MS;
  b.writeUInt32BE(Math.floor(t / 1000) >>> 0, 40);
  b.writeUInt32BE(Math.floor(((t % 1000) / 1000) * 2 ** 32) >>> 0, 44);
  return b;
}

const readTs = (b, o) => b.readUInt32BE(o) * 1000 + (b.readUInt32BE(o + 4) / 2 ** 32) * 1000 - NTP_EPOCH_OFFSET_MS;

/** Standard four-timestamp offset and round-trip delay. t0 = local send, t3 = local receive. */
export function parseNtpResponse(buf, t0, t3) {
  if (buf.length < 48) throw new KioskError('bad_ntp', 'NTP reply too short');
  const mode = buf[0] & 7;
  const stratum = buf[1];
  if (mode !== 4 && mode !== 5) throw new KioskError('bad_ntp', 'Not a server reply');
  if (stratum === 0) throw new KioskError('ntp_kod', 'Server sent a kiss-of-death packet');
  if ((buf[0] >> 6) === 3) throw new KioskError('ntp_unsynced', 'Server clock is not synchronised');
  const t1 = readTs(buf, 32);
  const t2 = readTs(buf, 40);
  const offsetMs = (t1 - t0 + (t2 - t3)) / 2;
  const delayMs = t3 - t0 - (t2 - t1);
  return { offsetMs, delayMs, stratum };
}

export function ntpQuery(server, { timeoutMs = 2500, port = 123, now = Date.now, socketFactory = () => dgram.createSocket('udp4') } = {}) {
  return new Promise((resolve, reject) => {
    const sock = socketFactory();
    const t0 = now();
    const timer = setTimeout(() => {
      sock.close();
      reject(new KioskError('ntp_timeout', `${server}: no reply`));
    }, timeoutMs);
    sock.on('error', (e) => {
      clearTimeout(timer);
      try { sock.close(); } catch { /* closed */ }
      reject(new KioskError('ntp_error', `${server}: ${e.message}`));
    });
    sock.on('message', (msg) => {
      clearTimeout(timer);
      const t3 = now();
      sock.close();
      try {
        resolve({ server, source: 'ntp', ...parseNtpResponse(msg, t0, t3) });
      } catch (e) {
        reject(e);
      }
    });
    sock.send(buildNtpRequest(t0), port, server, (err) => {
      if (err) {
        clearTimeout(timer);
        sock.close();
        reject(new KioskError('ntp_error', `${server}: ${err.message}`));
      }
    });
  });
}

/** HTTPS Date header fallback: one-second resolution, so it can only catch gross manipulation. */
export async function httpDateQuery(url, { fetchImpl = globalThis.fetch, now = Date.now, timeoutMs = 4000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const t0 = now();
    const res = await fetchImpl(url, { method: 'HEAD', signal: ctl.signal, cache: 'no-store' });
    const t3 = now();
    const d = Date.parse(res.headers.get('date') || '');
    if (!Number.isFinite(d)) throw new KioskError('no_date', 'Response had no Date header');
    return { server: new URL(url).host, source: 'http', offsetMs: d + 500 - (t0 + t3) / 2, delayMs: t3 - t0, stratum: null, resolutionMs: 1000 };
  } finally {
    clearTimeout(t);
  }
}

/** Asks several servers and returns the offset of the sample with the smallest round-trip delay (the least noisy one). */
export async function measureClock({ servers, httpFallback = [], query = ntpQuery, http = httpDateQuery, now = Date.now, queryOpts = {} }) {
  const results = await Promise.allSettled(servers.map((s) => query(s, { now, ...queryOpts })));
  let ok = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const errors = results.filter((r) => r.status === 'rejected').map((r) => r.reason?.message);
  if (!ok.length) {
    const h = await Promise.allSettled(httpFallback.map((u) => http(u, { now })));
    ok = h.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    errors.push(...h.filter((r) => r.status === 'rejected').map((r) => r.reason?.message));
  }
  if (!ok.length) return { ok: false, reason: 'no_reference', errors };
  ok.sort((a, b) => a.delayMs - b.delayMs);
  const best = ok[0];
  const spread = ok.length > 1 ? Math.max(...ok.map((o) => o.offsetMs)) - Math.min(...ok.map((o) => o.offsetMs)) : 0;
  return { ok: true, offsetMs: best.offsetMs, delayMs: best.delayMs, source: best.source, server: best.server, samples: ok.length, spreadMs: spread, errors };
}

export function timezoneSnapshot(now = new Date(), Intl_ = Intl) {
  return { zone: Intl_.DateTimeFormat().resolvedOptions().timeZone || 'unknown', offsetMin: -now.getTimezoneOffset() };
}

export class ClockGuard {
  constructor({ policy, bus, logger, api = null, servers = [], httpFallback = [], measure = measureClock, wall = Date.now, mono = () => Number(process.hrtime.bigint() / 1000000n), zone = timezoneSnapshot, jumpMs = 3000, tickMs = 1000 }) {
    this.policy = policy;
    this.bus = bus;
    this.logger = logger;
    this.api = api; // optional: server time check via ApiClient offset
    this.servers = servers;
    this.httpFallback = httpFallback;
    this.measure = measure;
    this.wall = wall;
    this.mono = mono;
    this.zoneOf = zone;
    this.jumpMs = jumpMs;
    this.tickMs = tickMs;
    this.baseZone = null;
    this.lastWall = null;
    this.lastMono = null;
    this.timer = null;
    this.checkTimer = null;
    this.last = null;
    this.violations = 0;
  }

  async start() {
    this.stop();
    this.baseZone = this.zoneOf();
    this.lastWall = this.wall();
    this.lastMono = this.mono();
    this.timer = setInterval(() => this.tick(), this.tickMs);
    this.timer.unref?.();
    this.checkTimer = setInterval(() => this.check().catch(() => {}), this.policy.clock.intervalMs);
    this.checkTimer.unref?.();
    return this.check();
  }

  stop() {
    clearInterval(this.timer);
    clearInterval(this.checkTimer);
    this.timer = this.checkTimer = null;
  }

  /** Cheap local checks, once a second: wall clock vs monotonic clock, and time-zone changes. */
  tick() {
    const w = this.wall();
    const m = this.mono();
    const drift = w - this.lastWall - (m - this.lastMono);
    this.lastWall = w;
    this.lastMono = m;
    if (Math.abs(drift) > this.jumpMs) this.#violation('clock_jump', { driftMs: drift });
    const z = this.zoneOf();
    if (z.zone !== this.baseZone.zone || z.offsetMin !== this.baseZone.offsetMin) {
      this.#violation('timezone_changed', { from: this.baseZone, to: z });
      this.baseZone = z;
    }
  }

  /** Network time check; the result is also available as `last` for the pre-flight report. */
  async check() {
    const r = await this.measure({ servers: this.servers, httpFallback: this.httpFallback, now: this.wall });
    this.last = { ...r, at: this.wall(), zone: this.zoneOf() };
    if (!r.ok) {
      this.bus.emit('clock.unverified', { reason: r.reason });
      return this.last;
    }
    if (Math.abs(r.offsetMs) > this.policy.clock.maxSkewMs) this.#violation('clock_skew', { offsetMs: Math.round(r.offsetMs), source: r.source, server: r.server });
    return this.last;
  }

  #violation(kind, detail) {
    this.violations += 1;
    this.logger.append('kiosk_clock_skew', { kind, ...detail }, { throttleKey: `clock:${kind}` });
    this.bus.emit('clock.violation', { kind, ...detail, action: this.policy.clock.action });
  }
}
