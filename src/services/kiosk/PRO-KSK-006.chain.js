import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { iso, ms, pj } from '../../kernel/util.js';
import { EVENTS } from '../../kernel/events.js';
import { canonical } from './PRO-KSK-001.signing.js';

const GENESIS = '0'.repeat(64);
const MAX_BATCH = 200;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const chainHash = (prev, r) => sha([prev, r.seq, r.type, r.severity, r.occurredAt, r.digest].join('|'));
const digestOf = (payload) => sha(canonical(payload));

function check(r, { expectSeq, prev, logKey }) {
  if (r.seq !== expectSeq) return 'sequence_gap';
  if (r.prev !== prev) return 'prev_mismatch';
  for (const f of ['type', 'severity', 'occurredAt', 'digest', 'hash', 'sig']) if (typeof r[f] !== 'string') return `missing_${f}`;
  if (r.payload && r.digest !== digestOf(r.payload)) return 'payload_mismatch';
  if (chainHash(prev, r) !== r.hash) return 'hash_mismatch';
  const mac = crypto.createHmac('sha256', logKey).update(r.hash).digest('hex');
  if (mac.length !== r.sig.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(r.sig))) return 'bad_signature';
  return null;
}

export default defineService(
  {
    code: 'PRO-KSK-006', key: 'kioskChain', name: 'Kiosk Event Intake and Chain Verification', status: 'built',
    limitations: 'The HMAC log key is derived by the server and delivered to the kiosk at handshake, so the chain proves the log was not edited after the fact by anyone WITHOUT that key. A candidate who can extract the key from a running kiosk process could forge a consistent chain; the native hardening that raises the cost of that is not tested here.',
  },
  (ctx) => ({
    /**
     * Verifies a batch of kiosk records against the stored chain head, then records the accepted events through the normal event path (so rules,
     * severity and the tamper log all apply). Replays are idempotent by clientKey. A break (gap, wrong prev, bad hash or bad signature) is recorded
     * once as an integrity event and the batch is refused: the kiosk must resend from the server's head, never skip.
     */
    async ingest(session, { instanceId, fromSeq, prevHash, events }) {
      if (!Array.isArray(events) || !events.length) throw badRequest('events[] required');
      if (events.length > MAX_BATCH) throw badRequest(`At most ${MAX_BATCH} events per request`);
      if (!instanceId) throw badRequest('instanceId required');
      const inst = (await ctx.db.query('SELECT instance_id FROM kiosk_instances WHERE session_id=$1 AND instance_id=$2', [session.id, instanceId])).rows[0];
      if (!inst) throw conflict('Unknown kiosk instance', 'unknown_instance');
      const logKey = ctx.svc.kioskLaunch.logKeyFor(session.id, instanceId);
      const head = (await ctx.db.query('SELECT * FROM kiosk_chain_heads WHERE session_id=$1 AND instance_id=$2', [session.id, instanceId])).rows[0];
      let expectSeq = head ? Number(head.last_seq) + 1 : 1;
      let prev = head ? head.last_hash : GENESIS;
      const out = { accepted: [], duplicates: [], rejected: [], head: head ? { seq: Number(head.last_seq), hash: head.last_hash } : { seq: 0, hash: GENESIS } };
      const settings = pj(session.policy_snapshot, {});
      void settings;
      let broke = null;
      for (const r of events) {
        if (!Number.isInteger(r.seq)) { out.rejected.push({ seq: r.seq, reason: 'bad_seq' }); continue; }
        if (r.seq < expectSeq) { out.duplicates.push(r.seq); continue; } // already stored: acknowledge so the kiosk stops resending
        if (broke) { out.rejected.push({ seq: r.seq, reason: 'after_break' }); continue; }
        const why = check(r, { expectSeq, prev, logKey });
        if (why) { broke = { seq: r.seq, reason: why }; out.rejected.push({ seq: r.seq, reason: why }); continue; }
        if (!EVENTS[r.type] || !r.type.startsWith('kiosk_')) { // a valid link in the chain, but not an event we accept: keep the chain moving and say so
          out.rejected.push({ seq: r.seq, reason: 'unknown_type' });
        } else {
          try {
            await ctx.record(session.id, {
              type: r.type, source: 'client', clientKey: `${instanceId}-${r.seq}`, clientTs: ms(r.occurredAt), occurredAt: Math.min(ctx.clock.now(), ms(r.occurredAt) || ctx.clock.now()),
              payload: { ...(r.payload || {}), kioskSeq: r.seq, instance: instanceId },
            });
            out.accepted.push(r.seq);
          } catch (e) { out.rejected.push({ seq: r.seq, reason: e.code || 'record_failed' }); }
        }
        await ctx.db.query('INSERT INTO kiosk_chain_records (session_id, instance_id, seq, hash, prev_hash, type, severity, digest, occurred_at, received_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
          [session.id, instanceId, r.seq, r.hash, r.prev, r.type, r.severity, r.digest, r.occurredAt, ctx.nowIso()]);
        prev = r.hash;
        expectSeq = r.seq + 1;
        out.head = { seq: r.seq, hash: r.hash };
      }
      const stored = out.head.seq;
      if (stored) {
        if (head) await ctx.db.query('UPDATE kiosk_chain_heads SET last_seq=$1, last_hash=$2, records=records+$3, updated_at=$4 WHERE session_id=$5 AND instance_id=$6', [stored, out.head.hash, out.accepted.length, ctx.nowIso(), session.id, instanceId]);
        else await ctx.db.query('INSERT INTO kiosk_chain_heads (session_id, instance_id, last_seq, last_hash, records, updated_at) VALUES ($1,$2,$3,$4,$5,$6)', [session.id, instanceId, stored, out.head.hash, out.accepted.length, ctx.nowIso()]);
      }
      if (broke) {
        const already = head?.broken_at;
        if (!already) {
          await ctx.db.query('UPDATE kiosk_chain_heads SET broken_at=$1, broken_reason=$2 WHERE session_id=$3 AND instance_id=$4', [broke.seq, broke.reason, session.id, instanceId]);
          await ctx.record(session.id, { type: 'kiosk_log_gap', source: 'server', payload: { brokenAt: broke.seq, reason: broke.reason, instance: instanceId } });
        }
        out.chainBroken = { seq: broke.seq, reason: broke.reason, resendFrom: expectSeq };
      }
      out.accepted = [...new Set(out.accepted)];
      return out;
    },

    /** Re-verifies everything stored for a session (a reviewer's "is this log intact" check). */
    async audit(sessionId) {
      const heads = (await ctx.db.query('SELECT * FROM kiosk_chain_heads WHERE session_id=$1', [sessionId])).rows;
      const result = [];
      for (const h of heads) {
        const recs = (await ctx.db.query('SELECT * FROM kiosk_chain_records WHERE session_id=$1 AND instance_id=$2 ORDER BY seq', [sessionId, h.instance_id])).rows;
        let prev = GENESIS; let ok = true; let badAt = null;
        for (const r of recs) {
          if (r.prev_hash !== prev || chainHash(prev, { seq: Number(r.seq), type: r.type, severity: r.severity, occurredAt: r.occurred_at, digest: r.digest }) !== r.hash) { ok = false; badAt = Number(r.seq); break; }
          prev = r.hash;
        }
        result.push({ instanceId: h.instance_id, records: recs.length, lastSeq: Number(h.last_seq), linksIntact: ok, firstBadSeq: badAt, brokenAt: h.broken_at ?? null, brokenReason: h.broken_reason ?? null });
      }
      return { sessionId, chains: result, at: iso(ctx.clock.now()) };
    },
  }),
);
