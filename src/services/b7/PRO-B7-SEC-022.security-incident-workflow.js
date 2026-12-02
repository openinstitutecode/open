import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, notFound } from '../../kernel/errors.js';
import { need, one, rows, nowIso } from './_util.js';
import { ms, pj, j } from '../../kernel/util.js';

export const PLAYBOOKS = {
  credential_compromise: ['revoke affected tokens and credentials', 'rotate shared secrets', 'review access logs since first suspicious use', 'confirm no data was read', 'notify affected users'],
  evidence_tampering: ['freeze affected evidence (legal hold)', 'verify integrity chain', 'identify who had access', 'restore from verified backup if needed'],
  unauthorised_access: ['disable the account or token', 'review what was accessed', 'check privilege escalation', 'assess personal-data exposure'],
  suspected_breach: ['contain: isolate affected systems', 'preserve logs', 'assess personal-data exposure', 'decide on regulator and subject notification'],
  availability: ['identify failing dependency', 'fail over or degrade', 'communicate to candidates and staff', 'confirm recovery'],
  other: ['assess scope', 'contain', 'record decision'],
};
const NEXT = { detected: ['contained', 'investigating'], contained: ['investigating'], investigating: ['notified', 'resolved'], notified: ['resolved'], resolved: [] };
const SLA_HOURS = { critical: 4, high: 12, medium: 48, low: 120 };

export default defineService(
  { code: 'PRO-B7-SEC-022', key: 'b7SecurityIncidents', name: 'Security Incident Workflow', status: 'built' },
  (ctx) => ({
    playbook(kind) { return PLAYBOOKS[kind] || PLAYBOOKS.other; },
    /** Opens the playbook checklist for an incident that already exists (breach response creates the record). */
    async start(principal, incidentId) {
      need(ctx, principal, 'security.manage'); const inc = await one(ctx, 'SELECT * FROM security_incidents WHERE id=$1', [incidentId]); if (!inc) throw notFound('No such security incident'); for (const step of this.playbook(inc.kind)) await ctx.db.query('INSERT INTO b7_security_playbook_steps (id,incident_id,step) VALUES ($1,$2,$3) ON CONFLICT (incident_id, step) DO NOTHING', [`${incidentId}:${Buffer.from(step).toString('base64url').slice(0, 24)}`, incidentId, step]);
      return this.view(incidentId);
    },
    async complete(principal, incidentId, step) { need(ctx, principal, 'security.manage'); const r = await ctx.db.query('UPDATE b7_security_playbook_steps SET done_by=$1, done_at=$2 WHERE incident_id=$3 AND step=$4 AND done_at IS NULL', [principal.userRef, nowIso(ctx), incidentId, String(step)]); if (!r.rowCount) throw conflict('step unknown or already done'); await this._log(incidentId, principal, `completed: ${step}`); return this.view(incidentId); },
    async _log(incidentId, principal, text) { const inc = await one(ctx, 'SELECT timeline FROM security_incidents WHERE id=$1', [incidentId]); const tl = pj(inc.timeline, []); tl.push({ at: nowIso(ctx), by: principal.userRef, text: String(text).slice(0, 300) }); await ctx.db.query('UPDATE security_incidents SET timeline=$1 WHERE id=$2', [j(tl), incidentId]); },
    /** Moves the incident along the allowed path. Resolving needs every playbook step done; closing a personal-data incident without a notification decision is refused. */
    async transition(principal, incidentId, to, note = '') {
      need(ctx, principal, 'security.manage'); const inc = await one(ctx, 'SELECT * FROM security_incidents WHERE id=$1', [incidentId]); if (!inc) throw notFound('No such security incident'); if (!(NEXT[inc.status] || []).includes(to)) throw conflict(`cannot move from ${inc.status} to ${to}`, 'bad_transition');
      if (to === 'resolved') { const open = await rows(ctx, 'SELECT step FROM b7_security_playbook_steps WHERE incident_id=$1 AND done_at IS NULL', [incidentId]); if (open.length) throw conflict('playbook steps remain', 'playbook_incomplete', { open: open.map((x) => x.step) }); if (Number(inc.personal_data_involved) && inc.status !== 'notified' && !/no notification required/i.test(note)) throw badRequest('personal data was involved: notify, or record "no notification required" with the reason', null, 'notification_decision_needed'); }
      await ctx.db.query('UPDATE security_incidents SET status=$1, closed_at=$2 WHERE id=$3', [to, to === 'resolved' ? nowIso(ctx) : null, incidentId]); await this._log(incidentId, principal, `${inc.status} → ${to}${note ? `: ${note}` : ''}`); return this.view(incidentId);
    },
    async view(incidentId) { const inc = await one(ctx, 'SELECT * FROM security_incidents WHERE id=$1', [incidentId]); if (!inc) throw notFound('No such security incident'); const steps = await rows(ctx, 'SELECT step,done_by,done_at FROM b7_security_playbook_steps WHERE incident_id=$1 ORDER BY step', [incidentId]); const sla = ms(inc.detected_at) + (SLA_HOURS[inc.severity] || 48) * 3600000; return { id: inc.id, kind: inc.kind, severity: inc.severity, status: inc.status, steps, timeline: pj(inc.timeline, []), containBy: new Date(sla).toISOString(), containOverdue: ['detected'].includes(inc.status) && ctx.clock.now() > sla, notifyBy: inc.notify_by || null }; },
    async overdue() { const r = await rows(ctx, "SELECT id,severity,detected_at,status FROM security_incidents WHERE status='detected'"); return r.filter((x) => ctx.clock.now() > ms(x.detected_at) + (SLA_HOURS[x.severity] || 48) * 3600000).map((x) => x.id); },
  }),
);
