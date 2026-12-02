// PR025 Offline Encrypted Log Buffering.
// An AES-256-GCM encrypted SQLite file (node:sqlite) holds every kiosk event until the server has acknowledged it, plus a small
// key/value area for exam state. Each row is sealed with its own nonce and bound to its sequence number as AAD, so rows cannot be
// swapped or replayed into another position. When the buffer is full the oldest low-value rows are dropped first and a gap record is logged.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { seal, open } from './crypto.js';
import { severityRank } from './events.js';
import { KioskError } from './util.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS events (
  seq INTEGER NOT NULL, session_id TEXT NOT NULL, id TEXT NOT NULL, client_key TEXT NOT NULL,
  type TEXT NOT NULL, severity TEXT NOT NULL, created_ms INTEGER NOT NULL, enc BLOB NOT NULL,
  synced_ms INTEGER, attempts INTEGER NOT NULL DEFAULT 0, compacted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (session_id, seq)
);
CREATE UNIQUE INDEX IF NOT EXISTS events_client_key ON events (client_key);
CREATE INDEX IF NOT EXISTS events_unsynced ON events (session_id, synced_ms, seq);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, enc BLOB NOT NULL, updated_ms INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
`;

export class LogStore {
  constructor({ file = ':memory:', keyProvider, maxBuffered = 20000, now = Date.now }) {
    if (!keyProvider) throw new KioskError('no_key', 'LogStore needs a key provider');
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    this.file = file;
    this.key = keyProvider.getKey();
    this.maxBuffered = maxBuffered;
    this.now = now;
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 3000;');
    this.db.exec(SCHEMA);
    this.q = {
      insert: this.db.prepare('INSERT INTO events (seq, session_id, id, client_key, type, severity, created_ms, enc) VALUES (?,?,?,?,?,?,?,?)'),
      pending: this.db.prepare('SELECT seq, enc FROM events WHERE session_id = ? AND synced_ms IS NULL ORDER BY seq LIMIT ?'),
      pendingCount: this.db.prepare('SELECT COUNT(*) AS n FROM events WHERE session_id = ? AND synced_ms IS NULL'),
      allCount: this.db.prepare('SELECT COUNT(*) AS n FROM events WHERE session_id = ?'),
      last: this.db.prepare('SELECT seq, enc FROM events WHERE session_id = ? ORDER BY seq DESC LIMIT 1'),
      all: this.db.prepare('SELECT seq, enc FROM events WHERE session_id = ? ORDER BY seq'),
      mark: this.db.prepare('UPDATE events SET synced_ms = ? WHERE session_id = ? AND seq = ? AND synced_ms IS NULL'),
      attempt: this.db.prepare('UPDATE events SET attempts = attempts + 1 WHERE session_id = ? AND seq >= ? AND seq <= ?'),
      purge: this.db.prepare('DELETE FROM events WHERE session_id = ? AND synced_ms IS NOT NULL AND synced_ms < ?'),
      oldLow: this.db.prepare(
        "SELECT seq, enc FROM events WHERE session_id = ? AND synced_ms IS NULL AND compacted = 0 AND severity IN ('info','low') ORDER BY seq LIMIT ?",
      ),
      rewrite: this.db.prepare('UPDATE events SET enc = ?, compacted = 1 WHERE session_id = ? AND seq = ?'),
      kvGet: this.db.prepare('SELECT enc FROM kv WHERE k = ?'),
      kvSet: this.db.prepare('INSERT INTO kv (k, enc, updated_ms) VALUES (?,?,?) ON CONFLICT(k) DO UPDATE SET enc = excluded.enc, updated_ms = excluded.updated_ms'),
      kvDel: this.db.prepare('DELETE FROM kv WHERE k = ?'),
      metaGet: this.db.prepare('SELECT v FROM meta WHERE k = ?'),
      metaSet: this.db.prepare('INSERT INTO meta (k, v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v = excluded.v'),
    };
  }

  #aad(session, seq) {
    return `ev|${session}|${seq}`;
  }

  /** Inserts a sealed record. When the buffer is over its limit, the payloads of the oldest unsent low-severity rows are shed
   *  (the row keeps its hash, signature and digest, so the chain still verifies) and { compacted } says how many. */
  insert(rec, sessionId) {
    const enc = seal(this.key, JSON.stringify(rec), this.#aad(sessionId, rec.seq));
    this.q.insert.run(rec.seq, sessionId, rec.id, rec.clientKey, rec.type, rec.severity, this.now(), enc);
    const n = Number(this.q.pendingCount.get(sessionId).n);
    if (n > this.maxBuffered) return { compacted: this.compact(sessionId, n - this.maxBuffered + Math.ceil(this.maxBuffered * 0.05)) };
    return { compacted: 0 };
  }

  /** Sheds payloads of the oldest unsent info/low rows. High and critical rows are never touched. */
  compact(sessionId, want) {
    let done = 0;
    for (const r of this.q.oldLow.all(sessionId, want)) {
      const rec = this.#decode(r, sessionId);
      const slim = { ...rec, payload: null, compacted: true };
      this.q.rewrite.run(seal(this.key, JSON.stringify(slim), this.#aad(sessionId, r.seq)), sessionId, r.seq);
      done += 1;
    }
    return done;
  }

  #decode(row, session) {
    return JSON.parse(open(this.key, row.enc, this.#aad(session, row.seq)).toString());
  }

  pending(sessionId, limit = 50) {
    return this.q.pending.all(sessionId, limit).map((r) => this.#decode(r, sessionId));
  }

  pendingCount(sessionId) {
    return Number(this.q.pendingCount.get(sessionId).n);
  }

  count(sessionId) {
    return Number(this.q.allCount.get(sessionId).n);
  }

  lastRecord(sessionId) {
    const r = this.q.last.get(sessionId);
    return r ? this.#decode(r, sessionId) : null;
  }

  all(sessionId) {
    return this.q.all.all(sessionId).map((r) => this.#decode(r, sessionId));
  }

  markSynced(sessionId, seqs) {
    const t = this.now();
    this.db.exec('BEGIN');
    try {
      for (const s of seqs) this.q.mark.run(t, sessionId, s);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  noteAttempt(sessionId, fromSeq, toSeq) {
    this.q.attempt.run(sessionId, fromSeq, toSeq);
  }

  /** Deletes acknowledged rows older than `olderThanMs` ago. Unacknowledged rows are never purged. */
  purgeSynced(sessionId, olderThanMs = 3600000) {
    return Number(this.q.purge.run(sessionId, this.now() - olderThanMs).changes);
  }

  setState(key, value) {
    this.q.kvSet.run(key, seal(this.key, JSON.stringify(value), `kv|${key}`), this.now());
  }

  getState(key, fallback = null) {
    const r = this.q.kvGet.get(key);
    return r ? JSON.parse(open(this.key, r.enc, `kv|${key}`).toString()) : fallback;
  }

  deleteState(key) {
    this.q.kvDel.run(key);
  }

  meta(key, value) {
    if (value === undefined) return this.q.metaGet.get(key)?.v ?? null;
    this.q.metaSet.run(key, String(value));
    return value;
  }

  /** Verifies every stored row still authenticates. Used by the self-test and by crash recovery. */
  verifyAll(sessionId) {
    const bad = [];
    for (const r of this.q.all.all(sessionId)) {
      try {
        this.#decode(r, sessionId);
      } catch {
        bad.push(r.seq);
      }
    }
    return { ok: bad.length === 0, corrupt: bad };
  }

  close() {
    try {
      this.db.close();
    } catch { /* already closed */ }
  }
}

export const compareSeverity = (a, b) => severityRank(a) - severityRank(b);
