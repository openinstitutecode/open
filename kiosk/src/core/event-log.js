// PR024 Immutable Violation Event Logger.
// Every record is timestamped, hash-chained to its predecessor (sha256) and signed (HMAC-SHA256 with the session log key).
// Deleting, editing or reordering a record breaks the chain, and the server verifies the same chain on ingest.
import { canonical, sha256Hex, uuid, Throttle } from './util.js';
import { hmacHex, safeEqual } from './crypto.js';
import { eventInfo, severityRank } from './events.js';

export const GENESIS = '0'.repeat(64);

export const digestOf = (payload) => sha256Hex(canonical(payload));

/** The chain covers a digest of the payload, so a compacted record (payload dropped to save space) still verifies. */
export const chainHash = (prev, r) => sha256Hex([prev, r.seq, r.type, r.severity, r.occurredAt, r.digest].join('|'));

/** Verifies a run of records. `prevHash` is the hash of the record before the first one (GENESIS at the start). Returns { ok, brokenAt, reason }. */
export function verifyChain(records, { logKey = null, prevHash = GENESIS, fromSeq = null } = {}) {
  let prev = prevHash;
  let expect = fromSeq ?? (records[0]?.seq ?? 1);
  for (const r of records) {
    if (r.seq !== expect) return { ok: false, brokenAt: r.seq, reason: 'sequence_gap' };
    if (r.prev !== prev) return { ok: false, brokenAt: r.seq, reason: 'prev_mismatch' };
    if (r.payload && r.digest !== digestOf(r.payload)) return { ok: false, brokenAt: r.seq, reason: 'payload_mismatch' };
    if (chainHash(prev, r) !== r.hash) return { ok: false, brokenAt: r.seq, reason: 'hash_mismatch' };
    if (logKey && (!r.sig || !safeEqual(hmacHex(logKey, r.hash), r.sig))) return { ok: false, brokenAt: r.seq, reason: 'bad_signature' };
    prev = r.hash;
    expect += 1;
  }
  return { ok: true, last: prev };
}

export class EventLogger {
  /**
   * @param store     LogStore (encrypted SQLite). Optional: without one, records stay in memory only (tests, dry runs).
   * @param bus       Bus; every appended record is published as 'log.appended'.
   * @param clock     { now() } wall clock, corrected by the server offset when available.
   */
  constructor({ store = null, bus = null, clock = { now: () => Date.now() }, instanceId = uuid(), maxPending = 500, dupWindowMs = 1500 } = {}) {
    this.store = store;
    this.bus = bus;
    this.clock = clock;
    this.instanceId = instanceId;
    this.maxPending = maxPending;
    this.logKey = null;
    this.sessionId = null;
    this.seq = 0;
    this.prev = GENESIS;
    this.pending = [];
    this.throttle = new Throttle(dupWindowMs, () => this.clock.now());
    this.counts = new Map();
    this.dropped = 0;
    this.memory = [];
  }

  get armed() {
    return !!this.logKey;
  }

  /** Called once the server has bound this kiosk to a session. Resumes the chain from disk after a restart. */
  arm({ logKey, sessionId }) {
    this.logKey = logKey;
    this.sessionId = sessionId;
    const last = this.store?.lastRecord(sessionId);
    if (last) {
      this.seq = last.seq;
      this.prev = last.hash;
    }
    const queued = this.pending.splice(0);
    for (const q of queued) this.#write(q.type, q.payload, q);
    return queued.length;
  }

  /**
   * Records an event. `throttleKey` suppresses identical repeats inside the duplicate window (a held-down shortcut must not write a
   * thousand rows) while still counting them: the next record that gets through carries `repeats`.
   */
  append(type, payload = {}, { severity = null, throttleKey = null } = {}) {
    const info = eventInfo(type);
    const sev = severity || info?.severity || 'info';
    const key = throttleKey === true ? `${type}|${canonical(payload)}` : throttleKey;
    if (key) {
      this.counts.set(key, (this.counts.get(key) || 0) + 1);
      if (!this.throttle.allow(key)) return null;
      const repeats = this.counts.get(key) - 1;
      this.counts.set(key, 0);
      if (repeats > 0) payload = { ...payload, repeats };
    }
    const entry = { type, payload, severity: sev, occurredAt: new Date(this.clock.now()).toISOString() };
    if (!this.armed) {
      if (this.pending.length >= this.maxPending) {
        this.dropped += 1;
        this.pending.shift();
      }
      this.pending.push(entry);
      return null;
    }
    return this.#write(type, payload, entry);
  }

  #write(type, payload, entry) {
    const rec = { seq: this.seq + 1, id: uuid(), type, severity: entry.severity, requirement: eventInfo(type)?.requirement || null, occurredAt: entry.occurredAt, payload, prev: this.prev };
    rec.digest = digestOf(payload);
    rec.clientKey = `${this.instanceId}-${rec.seq}`;
    rec.hash = chainHash(this.prev, rec);
    rec.sig = hmacHex(this.logKey, rec.hash);
    this.seq = rec.seq;
    this.prev = rec.hash;
    try {
      const r = this.store ? this.store.insert(rec, this.sessionId) : null;
      if (r?.compacted) this.#noteGap(r.compacted);
    } catch (e) {
      this.bus?.emit('log.store_failed', { message: String(e.message) });
    }
    if (!this.store) {
      this.memory.push(rec);
      if (this.memory.length > 5000) this.memory.shift();
    }
    this.bus?.emit('log.appended', rec);
    if (severityRank(rec.severity) >= severityRank('high')) this.bus?.emit('log.high', rec);
    return rec;
  }

  #noteGap(n) {
    this.dropped += n;
    // the gap marker is an ordinary chained record, so the server can see exactly how many payloads were shed locally
    this.#write('kiosk_log_gap', { compacted: n }, { severity: 'medium', occurredAt: new Date(this.clock.now()).toISOString() });
  }

  head() {
    return { seq: this.seq, hash: this.prev };
  }

  records() {
    return this.store ? this.store.all(this.sessionId) : [...this.memory];
  }
}
