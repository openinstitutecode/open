import { defineService } from '../../kernel/define.js';
import { badRequest, notFound } from '../../kernel/errors.js';
import { ms, uuid } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-RUL-004', key: 'warnings', name: 'Candidate Warning History', status: 'built' },
  (ctx) => ({
    /** Persist a warning shown to the candidate (delivery itself happens when the client polls /warnings). */
    async deliver(sessionId, { templateKey, message, severity = 'low', sentBy }) {
      const id = uuid();
      await ctx.db.query('INSERT INTO warnings (id, session_id, template_key, message, severity, sent_by, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [id, sessionId, templateKey, message, severity, sentBy, ctx.nowIso()]);
      await ctx.record(sessionId, { type: 'warning_sent', payload: { warningId: id, templateKey, sentBy } });
      return { id };
    },
    /** Candidate acknowledges; first acknowledgement time is kept. */
    async acknowledge(sessionId, warningId) {
      const w = (await ctx.db.query('SELECT id, acknowledged_at FROM warnings WHERE id=$1 AND session_id=$2', [warningId, sessionId])).rows[0];
      if (!w) throw notFound('warning not found');
      if (!w.acknowledged_at) await ctx.db.query('UPDATE warnings SET acknowledged_at=$1 WHERE id=$2', [ctx.nowIso(), warningId]);
      return { id: warningId, acknowledged: true };
    },
    async pending(sessionId) {
      return (await ctx.db.query('SELECT id, template_key, message, severity, created_at FROM warnings WHERE session_id=$1 AND acknowledged_at IS NULL ORDER BY created_at', [sessionId])).rows
        .map((r) => ({ id: r.id, templateKey: r.template_key, message: r.message, severity: r.severity, createdAt: ms(r.created_at) }));
    },
    async history(sessionId) {
      return (await ctx.db.query('SELECT * FROM warnings WHERE session_id=$1 ORDER BY created_at', [sessionId])).rows
        .map((r) => ({ id: r.id, templateKey: r.template_key, message: r.message, severity: r.severity, sentBy: r.sent_by, createdAt: ms(r.created_at), acknowledgedAt: ms(r.acknowledged_at) }));
    },
  }),
);
