import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { canonical } from './PRO-KSK-001.signing.js';

const EXPECTED = ['window', 'shortcuts', 'scanner', 'capture', 'clipboard', 'network'];

export default defineService(
  { code: 'PRO-KSK-011', key: 'kioskHeartbeat', name: 'Kiosk Heartbeat Cross-Checks', status: 'built' },
  (ctx) => {
    const last = new Map(); // sessionId -> { key, at } so a stuck condition is reported once per minute, not every beat
    const once = (sid, key) => { const p = last.get(`${sid}|${key}`); const now = ctx.clock.now(); if (p && now - p < 60000) return false; last.set(`${sid}|${key}`, now); return true; };
    return {
      /**
       * Looks at the kiosk part of a heartbeat. It never rejects the heartbeat (a rejected beat would look like a lost connection and punish
       * the candidate for a kiosk fault); it records what does not add up and lets reviewers decide.
       */
      async observe(session, kiosk, { devMode = false } = {}) {
        if (!kiosk || typeof kiosk !== 'object') return { checked: false };
        const findings = [];
        const guards = kiosk.guards && typeof kiosk.guards === 'object' ? kiosk.guards : null;
        if (!guards) return { checked: true, findings: [{ id: 'no_guards' }] };
        const digest = crypto.createHash('sha256').update(canonical(guards)).digest('hex');
        if (kiosk.digest !== digest) findings.push({ id: 'digest_mismatch' });
        const stopped = EXPECTED.filter((g) => guards[g] === false);
        if (stopped.length && !devMode && once(session.id, `stopped:${stopped.join(',')}`)) {
          await ctx.record(session.id, { type: 'kiosk_guards_degraded', source: 'server', payload: { stopped } });
          findings.push({ id: 'guards_stopped', stopped });
        }
        if (kiosk.head && Number.isInteger(kiosk.head.seq) && kiosk.head.seq > 0) {
          const inst = (await ctx.db.query('SELECT instance_id FROM kiosk_instances WHERE session_id=$1 ORDER BY ordinal DESC LIMIT 1', [session.id])).rows[0];
          if (inst) {
            const rec = (await ctx.db.query('SELECT hash FROM kiosk_chain_records WHERE session_id=$1 AND instance_id=$2 AND seq=$3', [session.id, inst.instance_id, kiosk.head.seq])).rows[0];
            if (rec && rec.hash !== kiosk.head.hash && once(session.id, 'headmismatch')) {
              await ctx.record(session.id, { type: 'kiosk_heartbeat_mismatch', source: 'server', payload: { seq: kiosk.head.seq } });
              findings.push({ id: 'head_mismatch', seq: kiosk.head.seq });
            }
          }
        }
        await ctx.db.query('UPDATE kiosk_instances SET last_seen_at=$1 WHERE session_id=$2 AND ended_at IS NULL', [ctx.nowIso(), session.id]);
        return { checked: true, findings };
      },
    };
  },
);
