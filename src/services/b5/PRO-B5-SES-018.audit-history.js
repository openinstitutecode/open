import { defineService } from '../../kernel/define.js';
import { notFound } from '../../kernel/errors.js';
import { need } from './_util.js';

export default defineService(
  { code: 'PRO-B5-SES-018', key: 'b5SessionHistory', name: 'Session Audit History', status: 'built' },
  (ctx) => ({
    /** Every state change of the session, recorded by the database trigger at the moment it happened (so nothing that bypasses the application is missed). */
    async history(principal, sessionId) {
      need(ctx, principal, 'session.view');
      const s = (await ctx.db.query('SELECT id, institution_id, state FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0]; if (!s || (principal.inst && s.institution_id !== principal.inst)) throw notFound('session not found');
      const rows = (await ctx.db.query('SELECT from_state, to_state, at FROM b5_session_transitions WHERE session_id=$1 ORDER BY at', [sessionId])).rows;
      return { sessionId, currentState: s.state, transitions: rows.map((r) => ({ from: r.from_state, to: r.to_state, at: r.at })) };
    },
  }),
);
