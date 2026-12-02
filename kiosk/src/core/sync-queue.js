// Delivers buffered kiosk events to the server in order. Safe to call from several timers: one flush runs at a time.
// A connection drop never loses events (they stay in the encrypted store) and never stops the exam; on return the backlog is sent
// oldest first, with a kiosk_sync_resumed record noting how long the kiosk was offline.
import { singleFlight, backoffMs } from './util.js';
import { GENESIS } from './event-log.js';

const PARK_REASONS = new Set(['unknown_type', 'record_failed', 'bad_seq']);

export class SyncQueue {
  constructor({ store, api, logger, bus, sessionIdRef, batchSize = 50, flushMs = 5000, clock = { now: () => Date.now() }, maxOfflineMinutes = 15, rand = Math.random }) {
    this.store = store;
    this.api = api;
    this.logger = logger;
    this.bus = bus;
    this.sessionIdRef = sessionIdRef; // () => session id
    this.batchSize = batchSize;
    this.flushMs = flushMs;
    this.clock = clock;
    this.maxOfflineMs = maxOfflineMinutes * 60000;
    this.rand = rand;
    this.online = true;
    this.offlineSince = null;
    this.failures = 0;
    this.nextTryAt = 0;
    this.sent = 0;
    this.rejected = 0;
    this.timer = null;
    this.limitRaised = false;
    this.chainRefusals = 0;
    this.flush = singleFlight(() => this.#flush());
  }

  start() {
    this.stop();
    this.timer = setInterval(() => {
      if (this.clock.now() >= this.nextTryAt) this.flush().catch(() => {});
    }, this.flushMs);
    this.timer.unref?.();
    this.bus?.on('log.high', () => this.flush().catch(() => {})); // high-severity events do not wait for the timer
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  status() {
    const sid = this.sessionIdRef();
    return {
      online: this.online,
      offlineSince: this.offlineSince,
      offlineMs: this.offlineSince ? this.clock.now() - this.offlineSince : 0,
      pending: sid ? this.store.pendingCount(sid) : 0,
      sent: this.sent,
      rejected: this.rejected,
      failures: this.failures,
    };
  }

  async #flush() {
    const sid = this.sessionIdRef();
    if (!sid) return { sent: 0 };
    let total = 0;
    for (let round = 0; round < 20; round++) {
      const batch = this.store.pending(sid, this.batchSize);
      if (!batch.length) break;
      const first = batch[0];
      let res;
      try {
        res = await this.api.postEvents({ fromSeq: first.seq, prevHash: first.prev || GENESIS, events: batch });
      } catch (e) {
        this.#failed(e, batch);
        return { sent: total, error: e.code };
      }
      this.#recovered();
      const acked = new Set([...(res.accepted || []), ...(res.duplicates || [])]);
      const bad = new Map((res.rejected || []).map((r) => [r.seq, r.reason]));
      if (acked.size) this.store.markSynced(sid, [...acked]);
      total += acked.size;
      this.sent += acked.size;
      if (bad.size) {
        // Only a record the server can never accept (a type it does not know) is parked. A chain refusal (gap, wrong link, "after_break")
        // is about ORDER, not about the record: parking it would lose genuine evidence, so it is kept and re-sent. If the same refusal
        // repeats five times the local chain is damaged beyond repair: park, and say so loudly.
        const poison = [...bad.entries()].filter(([, reason]) => PARK_REASONS.has(reason));
        const chain = [...bad.entries()].filter(([, reason]) => !PARK_REASONS.has(reason));
        if (poison.length) { this.rejected += poison.length; this.store.markSynced(sid, poison.map(([seq]) => seq)); }
        if (chain.length) {
          this.chainRefusals += 1;
          this.bus?.emit('sync.chain_refused', { reasons: chain.slice(0, 5).map(([seq, reason]) => ({ seq, reason })), attempts: this.chainRefusals, resendFrom: res.chainBroken?.resendFrom ?? null });
          if (this.chainRefusals >= 5) { this.rejected += chain.length; this.store.markSynced(sid, chain.map(([seq]) => seq)); this.chainRefusals = 0; }
        }
        this.bus?.emit('sync.rejected', { rejected: [...bad.entries()].map(([seq, reason]) => ({ seq, reason })) });
      } else if (acked.size) this.chainRefusals = 0;
      if (!acked.size) break;
    }
    return { sent: total };
  }

  #failed(err, batch) {
    this.failures += 1;
    const sid = this.sessionIdRef();
    if (err.network || err.retryable) {
      if (this.online) {
        this.online = false;
        this.offlineSince = this.clock.now();
        this.bus?.emit('sync.offline', { since: this.offlineSince });
      }
      this.nextTryAt = this.clock.now() + backoffMs(this.failures, { baseMs: 1000, capMs: 30000, rand: this.rand });
      if (this.clock.now() - this.offlineSince > this.maxOfflineMs && !this.limitRaised) {
        this.limitRaised = true;
        this.bus?.emit('sync.offline_limit', { offlineMs: this.clock.now() - this.offlineSince });
      }
    } else {
      // The server refused this batch outright (400/403/409). Count the attempt; after five the batch is parked.
      this.store.noteAttempt(sid, batch[0].seq, batch.at(-1).seq);
      this.bus?.emit('sync.refused', { code: err.code, status: err.status });
      if (this.failures >= 5) this.store.markSynced(sid, batch.map((b) => b.seq));
      this.nextTryAt = this.clock.now() + backoffMs(this.failures, { baseMs: 2000, capMs: 30000, rand: this.rand });
    }
  }

  #recovered() {
    if (!this.online) {
      const offlineMs = this.clock.now() - this.offlineSince;
      this.online = true;
      const sid = this.sessionIdRef();
      this.logger.append('kiosk_sync_resumed', { offlineMs, buffered: this.store.pendingCount(sid) });
      this.bus?.emit('sync.online', { offlineMs });
    }
    this.offlineSince = null;
    this.failures = 0;
    this.limitRaised = false;
    this.nextTryAt = 0;
  }

  /** Final drain before exit: keeps trying until the backlog is empty or the deadline passes. */
  async drain(deadlineMs = 10000) {
    const end = this.clock.now() + deadlineMs;
    while (this.clock.now() < end) {
      await this.flush();
      if (!this.store.pendingCount(this.sessionIdRef())) return true;
      await new Promise((r) => setTimeout(r, 250));
    }
    return this.store.pendingCount(this.sessionIdRef()) === 0;
  }
}
