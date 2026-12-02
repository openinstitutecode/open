import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { iso, j, ms, pj, uuid } from '../../kernel/util.js';

export const COMMANDS = ['warn', 'message', 'pause', 'resume', 'lock', 'unlock', 'terminate', 'ping', 'refresh_policy'];
const PERM = { warn: 'session.message', message: 'session.message', pause: 'pause.decide', resume: 'session.resume', lock: 'session.lock', unlock: 'session.resume', terminate: 'session.terminate', ping: 'session.message', refresh_policy: 'session.message' };
const TTL_MS = 5 * 60000;

export default defineService(
  {
    code: 'PRO-KSK-008', key: 'kioskCommands', name: 'Signed Remote Commands to the Kiosk', status: 'built',
    limitations: 'Delivery by WebSocket needs the hub in src/api/kiosk-ws.js, which is tested with a raw socket client only. The polling path is the guaranteed one.',
  },
  (ctx) => {
    const subscribers = new Map(); // sessionId -> Set<(doc) => void>
    return {
      /** Called by the WebSocket hub: a live connection for a session wants new commands pushed. */
      subscribe(sessionId, fn) {
        if (!subscribers.has(sessionId)) subscribers.set(sessionId, new Set());
        subscribers.get(sessionId).add(fn);
        return () => subscribers.get(sessionId)?.delete(fn);
      },

      /** Staff issue a command. It is stored (so it survives a dropped connection), signed, and pushed if the kiosk is connected. */
      async issue(principal, sessionId, { cmd, params = {} }) {
        if (!COMMANDS.includes(cmd)) throw badRequest(`Unknown command "${cmd}"`);
        await ctx.svc.rbac.authorize(principal, PERM[cmd], { sessionId });
        const s = (await ctx.db.query('SELECT id, state FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
        if (!['active', 'paused', 'locked', 'disconnected'].includes(s.state)) throw conflict(`Session is ${s.state}`, 'bad_state');
        if (['warn', 'message'].includes(cmd)) {
          const text = String(params.text || '').trim();
          if (!text || text.length > 400) throw badRequest('text of 1 to 400 characters required');
          params = { text };
        } else params = cmd === 'terminate' ? { reason: String(params.reason || '').slice(0, 200) } : {};
        if (cmd === 'terminate' && params.reason.trim().length < 10) throw badRequest('A reason of at least 10 characters is required');
        const last = (await ctx.db.query('SELECT MAX(seq) AS m FROM kiosk_commands WHERE session_id=$1', [sessionId])).rows[0].m;
        const seq = Number(last || 0) + 1;
        const id = uuid();
        const doc = ctx.svc.kioskSigning.sign('command', { sid: sessionId, id, seq, cmd, params, by: principal.userRef }, { ttlMs: TTL_MS });
        await ctx.db.query('INSERT INTO kiosk_commands (id, session_id, seq, cmd, params, issued_by, issued_at, expires_at, doc) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [id, sessionId, seq, cmd, j(params), principal.userRef, ctx.nowIso(), iso(ctx.clock.now() + TTL_MS), j(doc)]);
        await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: `kiosk.command.${cmd}`, targetType: 'session', targetId: sessionId, details: { seq, ...(cmd === 'terminate' ? { reason: params.reason } : {}) } });
        let pushed = 0;
        for (const fn of subscribers.get(sessionId) || []) { try { fn(doc); pushed += 1; } catch { /* a dead socket is dropped by the hub */ } }
        return { id, seq, delivered: pushed > 0 ? 'pushed' : 'queued' };
      },

      /** Commands after `after` that have not expired or been acknowledged. Re-delivery of an unacknowledged command is intended. */
      async pending(sessionId, after = 0) {
        const rows = (await ctx.db.query('SELECT * FROM kiosk_commands WHERE session_id=$1 AND seq>$2 AND acked_at IS NULL AND expires_at>$3 ORDER BY seq', [sessionId, Number(after) || 0, ctx.nowIso()])).rows;
        return { commands: rows.map((r) => pj(r.doc)), serverTime: ctx.clock.now() };
      },

      async ack(sessionId, id, ack) {
        const r = (await ctx.db.query('SELECT id FROM kiosk_commands WHERE id=$1 AND session_id=$2', [id, sessionId])).rows[0];
        if (!r) throw badRequest('unknown command');
        await ctx.db.query('UPDATE kiosk_commands SET acked_at=COALESCE(acked_at,$1), ack=$2 WHERE id=$3', [ctx.nowIso(), j({ ok: !!ack?.result?.ok, reason: ack?.result?.reason ? String(ack.result.reason).slice(0, 200) : null, at: ms(ack?.at) }), id]);
        return { ok: true };
      },

      async history(principal, sessionId) {
        await ctx.svc.rbac.authorize(principal, 'session.view', { sessionId });
        return (await ctx.db.query('SELECT id, seq, cmd, issued_by, issued_at, acked_at, ack FROM kiosk_commands WHERE session_id=$1 ORDER BY seq', [sessionId])).rows.map((r) => ({ ...r, ack: pj(r.ack) }));
      },
    };
  },
);
