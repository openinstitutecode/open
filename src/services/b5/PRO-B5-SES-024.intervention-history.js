import { defineService } from '../../kernel/define.js';
import { notFound } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { auditAs, need } from './_util.js';

const ACTIONS = ['session.lock', 'session.resume', 'session.terminate', 'session.extension', 'interruption.annotate', 'emergency.declare', 'emergency.resolve', 'invigilator.handover', 'invigilator.assign', 'alert.dispose'];

export default defineService(
  { code: 'PRO-B5-SES-024', key: 'b5Interventions', name: 'Administrative Intervention History', status: 'built' },
  (ctx) => ({
    /** Who intervened, when, why (the recorded reason) and what changed — read from the tamper-evident audit chain. Viewing it is itself audited. */
    async forSession(principal, sessionId) {
      need(ctx, principal, 'audit.view');
      const s = (await ctx.db.query('SELECT id, institution_id FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0]; if (!s || (principal.inst && s.institution_id !== principal.inst)) throw notFound('session not found');
      const rows = (await ctx.db.query(`SELECT actor, actor_role, action, details, at FROM proctoring_audit_logs WHERE target_id=$1 AND action IN (${ACTIONS.map((_, i) => `$${i + 2}`).join(',')}) ORDER BY seq`, [sessionId, ...ACTIONS])).rows;
      await auditAs(ctx, principal, 'session.interventions.view', 'session', sessionId, { count: rows.length });
      return { sessionId, interventions: rows.map((r) => { const d = pj(r.details, {}); return { at: r.at, actor: r.actor, role: r.actor_role, action: r.action, reason: d.reason || d.note || d.rationale || null, change: Object.fromEntries(Object.entries(d).filter(([k]) => !['reason', 'note', 'rationale'].includes(k)).slice(0, 8)) }; }) };
    },
  }),
);
