import { defineService } from '../../kernel/define.js';
import { iso, ms, uuid } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-SES-011', key: 'interruptions', name: 'Incident Documentation', status: 'built' },
  (ctx) => ({
    /** Opens an interruption (idempotent per kind while one is open). */
    async open(sessionId, kind, recordedBy = 'system') {
      const open = (await ctx.db.query('SELECT id FROM session_interruptions WHERE session_id=$1 AND kind=$2 AND ended_at IS NULL', [sessionId, kind])).rows[0];
      if (open) return open.id;
      const id = uuid();
      await ctx.db.query('INSERT INTO session_interruptions (id, session_id, kind, started_at, recorded_by) VALUES ($1,$2,$3,$4,$5)', [id, sessionId, kind, ctx.nowIso(), recordedBy]);
      await ctx.svc.b6InterruptionNotices?.onOpen(sessionId, kind, id).catch(() => {});
      return id;
    },
    /** Closes the open interruption of a kind and stores duration and the action taken. */
    async close(sessionId, kind, { action = null } = {}) {
      const row = (await ctx.db.query('SELECT id, started_at FROM session_interruptions WHERE session_id=$1 AND kind=$2 AND ended_at IS NULL', [sessionId, kind])).rows[0];
      if (!row) return null;
      const dur = ctx.clock.now() - ms(row.started_at);
      await ctx.db.query('UPDATE session_interruptions SET ended_at=$1, duration_ms=$2, action_taken=$3 WHERE id=$4', [ctx.nowIso(), dur, action, row.id]);
      return { id: row.id, durationMs: dur };
    },
    /** Staff annotate what was done about an interruption. */
    async annotate(principal, sessionId, interruptionId, action) {
      await ctx.svc.rbac.authorize(principal, 'interruption.record', { sessionId });
      const r = await ctx.db.query('UPDATE session_interruptions SET action_taken=$1 WHERE id=$2 AND session_id=$3', [action, interruptionId, sessionId]);
      if (!r.rowCount) throw new Error('interruption not found');
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'interruption.annotate', targetType: 'session', targetId: sessionId, details: { interruptionId, action } });
    },
    async list(sessionId) {
      return (await ctx.db.query('SELECT * FROM session_interruptions WHERE session_id=$1 ORDER BY started_at', [sessionId])).rows
        .map((r) => ({ id: r.id, kind: r.kind, startedAt: ms(r.started_at), endedAt: ms(r.ended_at), durationMs: r.duration_ms, actionTaken: r.action_taken, recordedBy: r.recorded_by }));
    },
  }),
);
