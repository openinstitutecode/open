import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';
import { ms, pj, uuid } from '../../kernel/util.js';

const FINAL_OK = ['passed', 'manual_passed'];

export default defineService(
  { code: 'PRO-ID-007', key: 'identityStatus', name: 'Identity Review Status', status: 'built' },
  (ctx) => ({
    /** Starts a pending check of a given method (idempotent per method while pending). */
    async open(session, method, { evidenceId = null, docHash = null } = {}) {
      const cur = (await ctx.db.query("SELECT id FROM identity_checks WHERE session_id=$1 AND method=$2 AND status='pending'", [session.id, method])).rows[0];
      if (cur) return cur.id;
      const id = uuid();
      await ctx.db.query('INSERT INTO identity_checks (id, session_id, method, status, evidence_id, doc_hash, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$7)',
        [id, session.id, method, method === 'roster' ? 'passed' : 'pending', evidenceId, docHash, ctx.nowIso()]);
      return id;
    },

    /** Reviewer decision. Only passes/fails the check; the reason is stored and audited. */
    async decide(principal, sessionId, checkId, { status, notes }) {
      await ctx.svc.rbac.authorize(principal, 'identity.review', { sessionId });
      if (!['passed', 'failed', 'manual_passed'].includes(status)) throw badRequest('status must be passed, failed or manual_passed');
      if (status === 'failed' && (!notes || notes.length < 5)) throw badRequest('A failed check needs notes');
      const chk = (await ctx.db.query('SELECT * FROM identity_checks WHERE id=$1 AND session_id=$2', [checkId, sessionId])).rows[0];
      if (!chk) throw badRequest('identity check not found for this session');
      if (['passed', 'manual_passed'].includes(chk.status) && status === 'failed' && !ctx.svc.rbac.hasPermission(principal, 'identity.override')) throw forbidden('Only an override-capable role may reverse a passed check');
      if (status === 'manual_passed' && !ctx.svc.rbac.hasPermission(principal, 'identity.override')) throw forbidden('manual_passed requires identity.override');
      await ctx.db.query('UPDATE identity_checks SET status=$1, reviewer=$2, notes=$3, updated_at=$4 WHERE id=$5', [status, principal.userRef, notes || null, ctx.nowIso(), checkId]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'identity.decide', targetType: 'session', targetId: sessionId, details: { checkId, method: chk.method, status, notes } });
      const s = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      await ctx.record(sessionId, { type: 'identity_status_changed', payload: { checkId, method: chk.method, status } });
      await ctx.svc.waitingRoom.tryAdmit(sessionId);
      return { checkId, status };
    },

    async list(sessionId) {
      return (await ctx.db.query('SELECT id, method, status, reviewer, notes, evidence_id, updated_at FROM identity_checks WHERE session_id=$1 ORDER BY created_at', [sessionId])).rows
        .map((r) => ({ id: r.id, method: r.method, status: r.status, reviewer: r.reviewer, notes: r.notes, evidenceId: r.evidence_id, updatedAt: ms(r.updated_at) }));
    },

    /** Every method required by the frozen policy must have a passing check (or a manual pass). */
    async satisfied(session) {
      const settings = pj(session.policy_snapshot);
      const checks = await this.list(session.id);
      const missing = [];
      const passing = checks.filter((c) => FINAL_OK.includes(c.status));
      for (const m of settings.identity.methods) {
        // A manual fallback or approved alternative check stands in for any non-roster method (PRO-ID-011 / PRO-ACC-005).
        const ok = passing.some((c) => c.method === m || (m !== 'roster' && ['manual_fallback', 'alternative'].includes(c.method)));
        if (!ok) missing.push(m);
      }
      return { ok: missing.length === 0, missing, checks };
    },
  }),
);
