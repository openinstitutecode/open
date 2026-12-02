import { defineService } from '../../kernel/define.js';
import { EVENTS, severityRank } from '../../kernel/events.js';
import { j, pj, uuid } from '../../kernel/util.js';

/**
 * Default rule table. A rule turns an observable event into an alert. Alerts are triage items for humans;
 * none of them is a finding of misconduct (PRO-AI-014 / PRO-RUL-011).
 */
const AGGREGATED_AI = ['camera_occluded', 'face_absence_prolonged', 'audio_activity_sustained', 'multiple_faces_sustained', 'multiple_speakers_sustained', 'head_pose_sustained', 'screen_anomaly_sustained'];

export const DEFAULT_RULES = [
  { id: 'R-INTEGRITY', match: (e) => e.category === 'integrity', kind: 'review', title: (e) => `Integrity signal: ${EVENTS[e.type].desc}`, windowSec: 60 },
  { id: 'R-REVIEW', match: (e) => e.category === 'review' && e.type !== 'threshold_exceeded', kind: 'review', title: (e) => EVENTS[e.type].desc, windowSec: 60 },
  { id: 'R-TECH', match: (e) => e.category === 'technical' && severityRank(e.severity) >= severityRank('medium'), kind: 'technical', title: (e) => `Technical: ${EVENTS[e.type].desc}`, windowSec: 120 },
  { id: 'R-AI', match: (e) => e.category === 'ai' && AGGREGATED_AI.includes(e.type), kind: 'ai_indicator', title: (e) => `Indicator (not a finding): ${EVENTS[e.type].desc}`, windowSec: 120, needsConfidence: true },
  { id: 'R-THRESHOLD', match: (e) => e.type === 'threshold_exceeded', kind: 'review', title: (e) => `Threshold exceeded: ${e.payload.rule}`, windowSec: 600 },
];

export default defineService(
  { code: 'PRO-RUL-001', key: 'eventRules', name: 'Configurable Event Rules', status: 'built' },
  (ctx) => ({
    /**
     * Called for every newly recorded event. Policy `rules.disabled: ["R-TECH"]` switches rules off per exam.
     * Alerts are de-duplicated per (rule, type, time bucket) so a flapping signal produces one alert, and each alert
     * stores the exact events that caused it (PRO-AI-009).
     */
    async evaluate(session, ev) {
      const settings = pj(session.policy_snapshot, {});
      const disabled = settings.rules?.disabled || [];
      const created = [];
      for (const rule of DEFAULT_RULES) {
        if (disabled.includes(rule.id) || !rule.match(ev)) continue;
        // model estimates below the policy's minimum confidence are stored as events but never raise a review alert (PRO-AI-012)
        if (rule.needsConfidence && !ctx.svc.modelProvenance.meetsThreshold(session, ev.confidence)) continue;
        const bucket = Math.floor(ev.occurredAt / (rule.windowSec * 1000));
        const key = `${rule.id}:${ev.type}:${bucket}`;
        const exp = { rule: rule.id, contributingEvents: [{ id: ev.id, seq: ev.seq, type: ev.type, severity: ev.severity }], source: ev.source };
        try {
          const id = uuid();
          await ctx.db.query(
            `INSERT INTO proctoring_alerts (id, session_id, rule_id, dedupe_key, kind, severity, title, explanation, confidence, status, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'open',$10)`,
            [id, session.id, rule.id, key, rule.kind, ev.severity, rule.title(ev), j(exp), ev.confidence, ctx.nowIso()]);
          created.push(id);
        } catch (e) { if (!ctx.db.isUniqueViolation(e)) throw e; }
      }
      if (ctx.svc.warningThresholds) await ctx.svc.warningThresholds.check(session, ev);
      if (ctx.svc.faceVisibility) await ctx.svc.faceVisibility.observe(session, ev);
      if (ctx.svc.faceCount) await ctx.svc.faceCount.observe(session, ev);
      if (ctx.svc.screenAnomaly) await ctx.svc.screenAnomaly.observe(session, ev);
      if (ctx.svc.correlation) await ctx.svc.correlation.evaluate(session, ev);
      return created;
    },
  }),
);
