import { defineService } from '../../kernel/define.js';
import { conflict, forbidden, unauthorized } from '../../kernel/errors.js';
import { ms, pj, hmacHex, iso } from '../../kernel/util.js';
import { loadSession } from '../../kernel/loaders.js';

const RESUMABLE = ['active', 'paused', 'disconnected'];
const RENEW_SKEW_MS = 5 * 60000;

export default defineService(
  { code: 'PRO-KSK-005', key: 'kioskStart', name: 'Kiosk Start, Resume and Token Renewal', status: 'built' },
  (ctx) => {
    const principalFor = (s) => ({ roles: ['candidate'], inst: s.institution_id, studentRef: s.student_ref, userRef: s.student_ref });
    const heartbeatSecFor = (s) => pj(s.policy_snapshot, {}).integrity?.heartbeatSec || 15;
    const shape = (s, tok, instanceId, now) => ({
      state: s.state, serverTime: now, deadlineAt: ms(s.deadline_at), remainingMs: Math.max(0, ms(s.deadline_at) - now), heartbeatSec: heartbeatSecFor(s),
      ...tok, renewSecret: ctx.svc.kioskLaunch.renewSecretFor(s.id, instanceId),
    });
    return {
      /**
       * A first start goes through the normal explicit-start service so every admission rule, the time window and device binding apply
       * exactly as for a browser candidate. A relaunch of a live session (crash recovery) rebinds to the SAME machine only, revokes the old
       * tokens (so a stale kiosk process cannot keep talking) and returns a fresh one.
       */
      async start({ ticket, traits = {} }) {
        const { t, session } = await ctx.svc.kioskLaunch.ticket(ticket);
        const inst = (await ctx.db.query('SELECT * FROM kiosk_instances WHERE session_id=$1 AND instance_id=$2', [session.id, t.instance_id])).rows[0];
        if (!inst) throw unauthorized('Kiosk instance is not registered', 'unknown_instance');
        const stable = { ua: 'measur-kiosk', platform: inst.platform, hw: inst.fingerprint };
        const now = ctx.clock.now();
        if (RESUMABLE.includes(session.state)) {
          const bind = await ctx.svc.deviceBinding.bindPrimary(session, stable, 'kiosk');
          if (bind.mismatch) throw forbidden('This session is bound to another computer', 'machine_mismatch');
          await ctx.svc.sessionToken.revokeAll(session.id);
          const fresh = await loadSession(ctx, session.id);
          const tok = ctx.svc.sessionToken.issue(fresh, bind.deviceId);
          await ctx.db.query('UPDATE kiosk_tickets SET started_at=COALESCE(started_at,$1) WHERE id=$2', [iso(now), t.id]);
          await ctx.record(session.id, { type: 'kiosk_crash_recovered', source: 'server', payload: { resumedBy: 'relaunch', instance: t.instance_id } });
          return { ...shape(fresh, tok, t.instance_id, now), resumed: true };
        }
        if (session.state === 'locked') throw conflict('This session is locked by an invigilator', 'locked');
        const r = await ctx.svc.sessionStart.start(principalFor(session), session.id, { traits: stable, label: 'kiosk' });
        await ctx.db.query('UPDATE kiosk_tickets SET started_at=$1 WHERE id=$2', [iso(now), t.id]);
        const fresh = await loadSession(ctx, session.id);
        return { ...shape(fresh, { token: r.token, signingKey: r.signingKey, expiresAt: r.expiresAt }, t.instance_id, now), resumed: false, questions: r.questions };
      },

      /** The token lasts a fixed time. A kiosk that proves it holds this instance's renew secret gets a new one without a ticket. */
      async renew({ sessionId, instanceId, proof }) {
        const s = await loadSession(ctx, sessionId);
        if (!RESUMABLE.includes(s.state)) throw conflict(`Session is ${s.state}`, 'bad_state');
        const inst = (await ctx.db.query('SELECT * FROM kiosk_instances WHERE session_id=$1 AND instance_id=$2 AND ended_at IS NULL', [sessionId, instanceId])).rows[0];
        if (!inst) throw unauthorized('Unknown kiosk instance', 'unknown_instance');
        const newest = (await ctx.db.query('SELECT instance_id FROM kiosk_instances WHERE session_id=$1 ORDER BY ordinal DESC LIMIT 1', [sessionId])).rows[0];
        if (newest.instance_id !== instanceId) throw unauthorized('A newer kiosk instance has taken over this session', 'superseded');
        const now = ctx.clock.now();
        if (!proof || !Number.isFinite(proof.ts) || Math.abs(now - proof.ts) > RENEW_SKEW_MS) throw unauthorized('Renewal proof is stale', 'bad_proof');
        const expect = hmacHex(ctx.svc.kioskLaunch.renewSecretFor(sessionId, instanceId), `renew|${sessionId}|${proof.ts}`);
        if (!ctx.svc.kioskLaunch.safeEqual(expect, String(proof.mac || ''))) throw unauthorized('Renewal proof is wrong', 'bad_proof');
        const dev = await ctx.svc.deviceBinding.primary(sessionId);
        const tok = ctx.svc.sessionToken.issue(s, dev.id); // same epoch: older tokens stay valid until they expire, the counter keeps rising
        return { ...tok, serverTime: now, remainingMs: Math.max(0, ms(s.deadline_at) - now) };
      },
    };
  },
);
