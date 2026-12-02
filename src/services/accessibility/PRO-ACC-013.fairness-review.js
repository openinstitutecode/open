import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';
import { j, ms, pj, uuid } from '../../kernel/util.js';

const FACTORS = ['lighting', 'disability', 'cultural_or_religious', 'environment', 'equipment', 'connectivity', 'other'];

export default defineService(
  { code: 'PRO-ACC-013', key: 'fairnessReview', name: 'Fairness Review', status: 'built' },
  (ctx) => ({
    /** Context the reviewer should weigh, drawn from what the system observed: it suggests, it never decides. */
    async context(sessionId) {
      const s = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      const sug = [];
      const ev = (await ctx.db.query("SELECT type, payload FROM proctoring_events WHERE session_id=$1 AND type IN ('stream_quality_poor','camera_occluded','network_instability','heartbeat_lost','face_absence_prolonged')", [sessionId])).rows;
      if (ev.some((e) => e.type === 'stream_quality_poor' && /too_dark|overexposed/.test(String(e.payload)))) sug.push({ factor: 'lighting', because: 'camera quality was reported too dark or overexposed' });
      if (ev.some((e) => ['network_instability', 'heartbeat_lost'].includes(e.type))) sug.push({ factor: 'connectivity', because: 'network instability or heartbeat loss occurred' });
      if (ev.some((e) => e.type === 'stream_quality_poor' && /low_resolution|low_frame_rate/.test(String(e.payload)))) sug.push({ factor: 'equipment', because: 'low resolution or frame rate reported' });
      const adj = pj(s.policy_sources, {}).adjustments || [];
      if (adj.length) sug.push({ factor: 'disability', because: `${adj.length} approved accommodation adjustment(s) applied to this attempt` });
      if (pj(s.preflight, {})?.decision?.lowBandwidthSuggested) sug.push({ factor: 'connectivity', because: 'preflight suggested low-bandwidth mode' });
      return { sessionId, suggestions: sug, aiIndicatorsPresent: ev.some((e) => e.type === 'face_absence_prolonged' || e.type === 'camera_occluded') };
    },
    async record(principal, { sessionId, incidentId = null, factors, notes, outcome }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'alert.review') && !ctx.svc.rbac.hasPermission(principal, 'incident.review') && !ctx.svc.rbac.hasPermission(principal, 'incident.manage')) throw forbidden('A reviewer role is required');
      if (!Array.isArray(factors) || !factors.length || factors.some((f) => !FACTORS.includes(f))) throw badRequest(`factors must be a non-empty subset of ${FACTORS.join(', ')}`);
      if (!['no_effect', 'may_have_affected', 'affected'].includes(outcome)) throw badRequest('outcome must be no_effect, may_have_affected or affected');
      if (!notes || notes.trim().length < 10) throw badRequest('notes (min 10 chars) required');
      const s = (await ctx.db.query('SELECT institution_id FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      if (!s || s.institution_id !== principal.inst) throw forbidden('Session outside your institution');
      const id = uuid();
      await ctx.db.query('INSERT INTO fairness_reviews (id, session_id, incident_id, factors, notes, outcome, reviewer, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [id, sessionId, incidentId, j(factors), notes.trim(), outcome, principal.userRef, ctx.nowIso()]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'fairness.review', targetType: 'session', targetId: sessionId, details: { factors, outcome, incidentId } });
      if (incidentId) await ctx.svc.caseAudit.add(incidentId, { kind: 'status', actor: principal.userRef, role: principal.roles[0], outcome: `fairness_review:${outcome}`, rationale: notes, data: { factors } });
      return { id };
    },
    async forSession(sessionId) {
      return (await ctx.db.query('SELECT * FROM fairness_reviews WHERE session_id=$1 ORDER BY created_at', [sessionId])).rows.map((r) => ({ id: r.id, incidentId: r.incident_id, factors: pj(r.factors), notes: r.notes, outcome: r.outcome, reviewer: r.reviewer, at: ms(r.created_at) }));
    },
  }),
);
