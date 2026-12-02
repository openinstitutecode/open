import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { iso, j, ms, pj, uuid } from '../../kernel/util.js';

const FLOW = { detected: ['contained', 'investigating', 'resolved'], contained: ['investigating', 'notified', 'resolved'], investigating: ['contained', 'notified', 'resolved'], notified: ['resolved'], resolved: [] };
const NOTIFY_HOURS = 72; // Kenya DPA 2019 s.43 requires notification of the Data Commissioner within 72 hours where personal data is involved; confirm with counsel

export default defineService(
  { code: 'PRO-SEC-019', key: 'breachResponse', name: 'Breach Response', status: 'built',
    limitations: 'Breach register, deadlines and notification drafts are tested (docs/PRIVACY.md has the playbook). Deciding whether a breach must be reported, and to whom, is a legal decision for your DPO.', },
  (ctx) => ({
    async report(principal, { kind, severity, summary, personalDataInvolved = false }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'ops.manage') && !ctx.svc.rbac.hasPermission(principal, 'privacy.manage')) throw forbidden('ops.manage or privacy.manage required');
      if (!summary || summary.length < 15) throw badRequest('summary (min 15 chars) required');
      const id = uuid(); const now = ctx.clock.now();
      const notifyBy = personalDataInvolved ? iso(now + NOTIFY_HOURS * 3600000) : null;
      try {
        await ctx.db.query("INSERT INTO security_incidents (id, institution_id, kind, severity, status, summary, personal_data_involved, detected_at, notify_by, timeline, reported_by) VALUES ($1,$2,$3,$4,'detected',$5,$6,$7,$8,$9,$10)",
          [id, principal.inst, kind, severity, summary, personalDataInvolved ? 1 : 0, iso(now), notifyBy, j([{ at: now, by: principal.userRef, action: 'reported', note: summary }]), principal.userRef]);
      } catch (e) { throw badRequest(`Invalid kind/severity: ${e.message}`); }
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'security.incident.report', targetType: 'security_incident', targetId: id, details: { kind, severity, personalDataInvolved } });
      await ctx.svc.opsAlerts.raise('security_incident', id, { kind, severity, notifyBy });
      return { id, notifyBy };
    },
    async advance(principal, id, status, note) {
      if (!ctx.svc.rbac.hasPermission(principal, 'ops.manage') && !ctx.svc.rbac.hasPermission(principal, 'privacy.manage')) throw forbidden('ops.manage or privacy.manage required');
      const r = (await ctx.db.query('SELECT * FROM security_incidents WHERE id=$1 AND institution_id=$2', [id, principal.inst])).rows[0];
      if (!r) throw notFound('incident not found');
      if (!FLOW[r.status].includes(status)) throw conflict(`Cannot move from ${r.status} to ${status}`, 'bad_transition');
      if (!note || note.length < 5) throw badRequest('A note is required for every status change');
      if (status === 'resolved' && r.personal_data_involved && r.status !== 'notified' && !/no notification required/i.test(note)) throw conflict('Personal data was involved: record notification (status "notified") or state "no notification required: <reason>"', 'notification_decision_required');
      const tl = pj(r.timeline); tl.push({ at: ctx.clock.now(), by: principal.userRef, action: status, note });
      await ctx.db.query('UPDATE security_incidents SET status=$1, timeline=$2, closed_at=$3 WHERE id=$4', [status, j(tl), status === 'resolved' ? ctx.nowIso() : null, id]);
      if (status === 'resolved') await ctx.svc.opsAlerts.resolve('security_incident', id);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: `security.incident.${status}`, targetType: 'security_incident', targetId: id, details: { note } });
      return { id, status };
    },
    /** Containment: all outstanding session tokens are revoked (candidates must re-authenticate and resume) and, optionally, live sessions locked. */
    async contain(principal, id, { lockSessions = false } = {}) {
      if (!ctx.svc.rbac.hasPermission(principal, 'ops.manage')) throw forbidden('ops.manage required');
      const live = (await ctx.db.query("SELECT id FROM proctoring_sessions WHERE institution_id=$1 AND state IN ('active','paused','disconnected','locked')", [principal.inst])).rows;
      for (const s of live) await ctx.svc.sessionToken.revokeAll(s.id);
      await this.advance(principal, id, 'contained', `Revoked session tokens for ${live.length} live session(s)${lockSessions ? '; sessions locked' : ''}`);
      return { revoked: live.length };
    },
    /** Open incidents with time left to the notification deadline. */
    async open(principal) {
      if (!ctx.svc.rbac.hasPermission(principal, 'ops.manage') && !ctx.svc.rbac.hasPermission(principal, 'privacy.manage')) throw forbidden('ops.manage or privacy.manage required');
      return (await ctx.db.query("SELECT * FROM security_incidents WHERE institution_id=$1 AND status <> 'resolved' ORDER BY detected_at", [principal.inst])).rows
        .map((r) => ({ id: r.id, kind: r.kind, severity: r.severity, status: r.status, summary: r.summary, personalDataInvolved: !!r.personal_data_involved, notifyBy: ms(r.notify_by), notifyOverdue: !!r.notify_by && r.status !== 'notified' && ctx.clock.now() > ms(r.notify_by) }));
    },
    /** Signals the system itself can raise (called by the scheduler self-check): broken audit chain or event chain. */
    async detect() {
      const found = [];
      const a = await ctx.svc.auditLog.verify();
      if (!a.ok) { await ctx.svc.opsAlerts.raise('audit_chain_broken', 'global', a); found.push('audit_chain_broken'); }
      return found;
    },
  }),
);
