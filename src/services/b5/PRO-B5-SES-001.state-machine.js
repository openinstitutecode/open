import { defineService } from '../../kernel/define.js';
import { conflict } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-B5-SES-001', key: 'b5SessionStates', name: 'Formal Session State Machine', status: 'built' },
  (ctx) => ({
    /** The single source of truth is the b5_session_transition_rules table; a database trigger enforces it on EVERY update of proctoring_sessions.state, whichever code (or person with SQL access) makes the change. */
    async rules() { return (await ctx.db.query('SELECT from_state, to_state FROM b5_session_transition_rules ORDER BY from_state, to_state')).rows.map((r) => [r.from_state, r.to_state]); },
    async graph() { const g = {}; for (const [a, b] of await this.rules()) (g[a] ||= []).push(b); const states = new Set([...Object.keys(g), ...Object.values(g).flat()]); return { transitions: g, terminal: [...states].filter((s) => !g[s]) }; },
    async legal(from, to) { return !!(await ctx.db.query('SELECT 1 AS x FROM b5_session_transition_rules WHERE from_state=$1 AND to_state=$2', [from, to])).rows[0]; },
    async assert(from, to) { if (from !== to && !(await this.legal(from, to))) throw conflict(`Illegal session transition ${from} -> ${to}`, 'illegal_session_transition'); },
    isIllegalTransitionError: (e) => /illegal session transition/i.test(String(e?.message || '')),
  }),
);
