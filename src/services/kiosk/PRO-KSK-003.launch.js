import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, gone, unauthorized } from '../../kernel/errors.js';
import { iso, ms, pj, randomToken, sha256, uuid, hmacHex } from '../../kernel/util.js';
import { loadSession } from '../../kernel/loaders.js';

const FIRST_REDEEM_TTL_MS = 15 * 60000;
const LIVE_STATES = ['waiting', 'admitted', 'active', 'paused', 'disconnected', 'locked'];

export default defineService(
  {
    code: 'PRO-KSK-003', key: 'kioskLaunch', name: 'Kiosk Launch Link and Handshake', status: 'built',
    limitations: 'The custom-protocol hand-off (measur-kiosk://) is built and tested only as a string/URL contract. Registering the protocol with a real operating system and having a browser open it has not been tested.',
  },
  (ctx) => {
    const origin = () => String(ctx.config.publicBaseUrl || ctx.config.baseUrl || 'http://localhost:8080').replace(/\/+$/, '');
    // Per-instance secrets are derived, not stored: the server can recompute them for any instance it has seen.
    const logKeyFor = (sid, inst) => hmacHex(ctx.config.tokenSecret, `kiosk-log|${sid}|${inst}`);
    const renewSecretFor = (sid, inst) => hmacHex(ctx.config.tokenSecret, `kiosk-renew|${sid}|${inst}`);
    return {
      logKeyFor,
      renewSecretFor,

      /** The candidate asks for a launch link for their own session. The link carries a one-time-bound token, never the session id. */
      async mintLink(principal, sessionId) {
        const s = await ctx.svc.rbac.authorizeCandidate(principal, sessionId);
        const full = await loadSession(ctx, s.id);
        if (!LIVE_STATES.includes(full.state)) throw conflict(`A ${full.state} session cannot be opened in the kiosk`, 'bad_state');
        const token = randomToken(32);
        const now = ctx.clock.now();
        const id = uuid();
        await ctx.db.query('INSERT INTO kiosk_tickets (id, session_id, student_ref, exam_id, token_hash, created_at, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
          [id, full.id, full.student_ref, full.exam_id, sha256(token), iso(now), iso(now + FIRST_REDEEM_TTL_MS)]);
        return { url: `measur-kiosk://start?lt=${token}&api=${encodeURIComponent(origin())}&exam=${encodeURIComponent(full.exam_id)}`, expiresInSec: FIRST_REDEEM_TTL_MS / 1000, ticketId: id };
      },

      /**
       * The kiosk presents its launch token and describes itself. Returns the signed policy, the blocklist, a ticket for the next calls, and the
       * per-instance log key. A token redeemed once is bound to that machine's fingerprint: the same machine may relaunch (crash recovery),
       * a different machine may not.
       */
      async redeem({ launchToken, instance }, { ip = null } = {}) {
        if (!launchToken || typeof launchToken !== 'string' || launchToken.length > 200) throw badRequest('launchToken required');
        const inst = instance || {};
        if (!inst.instanceId || !/^[\w-]{8,64}$/.test(inst.instanceId)) throw badRequest('instance.instanceId required');
        const t = (await ctx.db.query('SELECT * FROM kiosk_tickets WHERE token_hash=$1', [sha256(launchToken)])).rows[0];
        if (!t) throw unauthorized('Launch link is not valid', 'bad_launch_token');
        const now = ctx.clock.now();
        if (now > ms(t.expires_at)) throw gone('This launch link has expired. Open the exam page again to get a new one.', 'launch_expired');
        const s = await loadSession(ctx, t.session_id);
        if (!LIVE_STATES.includes(s.state)) throw conflict(`This session is ${s.state}`, 'bad_state');
        const fp = String(inst.fingerprint || '');
        const prior = (await ctx.db.query('SELECT fingerprint FROM kiosk_instances WHERE session_id=$1 ORDER BY ordinal LIMIT 1', [s.id])).rows[0];
        if (prior && prior.fingerprint && fp && prior.fingerprint !== fp) {
          await ctx.svc.auditLog.record({ actor: 'kiosk', role: 'system', action: 'kiosk.handshake.refused', targetType: 'session', targetId: s.id, details: { reason: 'machine_mismatch', ip } });
          throw forbidden('This session is already bound to another computer. Ask an invigilator.', 'machine_mismatch');
        }
        const ticket = randomToken(24);
        const known = (await ctx.db.query('SELECT id FROM kiosk_instances WHERE session_id=$1 AND instance_id=$2', [s.id, inst.instanceId])).rows[0];
        const caps = JSON.stringify(inst.native || null);
        if (known) await ctx.db.query('UPDATE kiosk_instances SET last_seen_at=$1 WHERE id=$2', [iso(now), known.id]);
        else {
          await ctx.db.query('INSERT INTO kiosk_instances (id, session_id, instance_id, ordinal, fingerprint, version, platform, arch, capabilities, log_key_ref, renew_ref, first_seen_at, last_seen_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12)',
            [uuid(), s.id, inst.instanceId, Number((await ctx.db.query('SELECT COUNT(*) AS n FROM kiosk_instances WHERE session_id=$1', [s.id])).rows[0].n) + 1, fp || null, String(inst.version || '').slice(0, 32), String(inst.platform || '').slice(0, 16), String(inst.arch || '').slice(0, 16), caps, sha256(logKeyFor(s.id, inst.instanceId)).slice(0, 12), sha256(renewSecretFor(s.id, inst.instanceId)).slice(0, 12), iso(now)]);
        }
        // After the first redemption the link must keep working for crash relaunches, so its life follows the exam instead of 15 minutes.
        const extendTo = s.deadline_at ? ms(s.deadline_at) + 30 * 60000 : now + 4 * 3600000;
        await ctx.db.query('UPDATE kiosk_tickets SET ticket_hash=$1, redeemed_at=COALESCE(redeemed_at,$2), instance_id=$3, expires_at=$4 WHERE id=$5', [sha256(ticket), iso(now), inst.instanceId, iso(Math.max(extendTo, ms(t.expires_at))), t.id]);

        const policy = await ctx.svc.kioskPolicy.forSession(s);
        const exam = (await ctx.db.query('SELECT * FROM portal_exams WHERE exam_id=$1', [s.exam_id])).rows[0];
        const examUrl = `${origin()}/app/candidate.html?kiosk=1&session=${encodeURIComponent(s.id)}`;
        const policyDoc = ctx.svc.kioskSigning.sign('kiosk-policy', {
          sid: s.id, examUrl, examOrigins: [], policy, profile: s.profile, mediaHosts: [], grants: pj(s.policy_snapshot, {}).lockdown?.assistiveAllowances || [],
          instance: inst.instanceId, examTitle: exam?.title || null,
        }, { ttlMs: 30 * 60000 });
        const blocklistDoc = await ctx.svc.kioskBlocklist.signedCurrent();
        const relaunch = !!known || (await ctx.db.query('SELECT COUNT(*) AS n FROM kiosk_instances WHERE session_id=$1', [s.id])).rows[0].n > 1;
        return { sessionId: s.id, ticket, state: s.state, relaunch, policyDoc, blocklistDoc, logKey: logKeyFor(s.id, inst.instanceId), serverTime: now };
      },

      /** Validates the ticket from a redeem call. Returns { ticket row, session }. */
      async ticket(ticketToken) {
        if (!ticketToken || typeof ticketToken !== 'string') throw unauthorized('Ticket required', 'bad_ticket');
        const t = (await ctx.db.query('SELECT * FROM kiosk_tickets WHERE ticket_hash=$1', [sha256(ticketToken)])).rows[0];
        if (!t) throw unauthorized('Ticket is not valid', 'bad_ticket');
        if (ctx.clock.now() > ms(t.expires_at)) throw gone('Ticket expired', 'ticket_expired');
        return { t, session: await loadSession(ctx, t.session_id) };
      },
      LIVE_STATES,
      safeEqual: (a, b) => { const A = Buffer.from(String(a)), B = Buffer.from(String(b)); return A.length === B.length && crypto.timingSafeEqual(A, B); },
    };
  },
);
