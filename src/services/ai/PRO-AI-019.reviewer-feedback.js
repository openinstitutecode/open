import { defineService } from '../../kernel/define.js';
import { uuid } from '../../kernel/util.js';
import { badRequest as _bad, conflict as _conf, notFound as _nf } from '../../kernel/errors.js';
import { badRequest, conflict, notFound, forbidden } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-AI-019', key: 'reviewerFeedback', name: 'Reviewer Feedback Loop', status: 'built',
    limitations: 'Produces calibration PROPOSALS from human-closed outcomes (second administrator must approve; nothing is applied automatically). It does not train or tune a model, because there is no model in this build.', },
  (ctx) => ({
    /** Label per alert: "irrelevant"/"dismissed" = false positive; "confirmed-for-review" only counts when the session's case finished with a substantiated finding. */
    async labels(principal, { rule = null } = {}) {
      if (!ctx.svc.rbac.hasPermission(principal, 'report.view')) throw forbidden('report.view required');
      const rows = (await ctx.db.query("SELECT a.id, a.rule_id, a.status, a.confidence, a.session_id, a.explanation FROM proctoring_alerts a JOIN proctoring_sessions s ON s.id=a.session_id WHERE a.kind='ai_indicator' AND a.status NOT IN ('open','acknowledged') AND s.institution_id=$1", [principal.inst])).rows;
      const out = [];
      for (const r of rows) {
        if (rule && r.rule_id !== rule) continue;
        const inc = (await ctx.db.query("SELECT finding, status FROM proctoring_incidents WHERE session_id=$1 AND status='closed' ORDER BY created_at DESC LIMIT 1", [r.session_id])).rows[0];
        const label = ['irrelevant', 'dismissed'].includes(r.status) ? 'false_positive' : inc?.finding === 'substantiated' ? 'confirmed_by_closed_case' : inc ? 'not_confirmed' : 'unlabelled';
        if (label === 'unlabelled') continue; // governed: no label without a completed human process
        out.push({ alertId: r.id, rule: r.rule_id, confidence: r.confidence, label });
      }
      return out;
    },
    async summary(principal) {
      const labels = await this.labels(principal);
      const by = {};
      for (const l of labels) { const x = (by[l.rule] ||= { total: 0, false_positive: 0, confirmed_by_closed_case: 0, not_confirmed: 0 }); x.total++; x[l.label]++; }
      return { labelled: labels.length, byRule: by, use: 'threshold review by a governed process; not automatic tuning' };
    },
    /**
     * Calibration PROPOSALS (never applied automatically): for each rule with enough human-closed labels, find the smallest confidence cut-off that would have removed at least half
     * of the false positives while losing at most one in ten confirmed cases. A different administrator must approve; approval records the decision and the suggested policy value.
     */
    async proposeCalibrations(principal, { minLabels = 20 } = {}) {
      const labels = await this.labels(principal); const by = {}; for (const l of labels) (by[l.rule] ||= []).push(l);
      const out = [];
      for (const [rule, ls] of Object.entries(by)) {
        if (ls.length < minLabels) continue; const fps = ls.filter((l) => l.label === 'false_positive'); const ok = ls.filter((l) => l.label === 'confirmed_by_closed_case'); if (!fps.length) continue;
        const floor = Math.min(...ls.map((l) => Number(l.confidence))); const cuts = [...new Set(ls.map((l) => Number(l.confidence)))].sort((a, b) => a - b);
        const cut = cuts.find((c) => c > floor && fps.filter((l) => Number(l.confidence) < c).length >= fps.length / 2 && ok.filter((l) => Number(l.confidence) < c).length <= Math.floor(ok.length / 10));
        if (cut === undefined) continue;
        const dup = (await ctx.db.query("SELECT id FROM detector_calibrations WHERE rule_ref=$1 AND status='proposed'", [rule])).rows[0]; if (dup) continue;
        const id = uuid(); const basis = { labelled: ls.length, falsePositives: fps.length, confirmed: ok.length, removedFalsePositives: fps.filter((l) => Number(l.confidence) < cut).length, lostConfirmed: ok.filter((l) => Number(l.confidence) < cut).length };
        await ctx.db.query("INSERT INTO detector_calibrations (id, institution_id, rule_ref, from_threshold, to_threshold, basis, status, proposed_by, created_at) VALUES ($1,$2,$3,$4,$5,$6,'proposed',$7,$8)", [id, principal.inst, rule, floor, cut, JSON.stringify(basis), principal.userRef, ctx.nowIso()]); out.push({ id, rule, from: floor, to: cut, basis });
      }
      return { proposals: out };
    },
    async list(principal, status) { const rows = (await ctx.db.query('SELECT * FROM detector_calibrations WHERE institution_id=$1 ORDER BY created_at DESC', [principal.inst])).rows; return rows.filter((r) => !status || r.status === status); },
    async decide(principal, id, { approve, note }) {
      const r = (await ctx.db.query('SELECT * FROM detector_calibrations WHERE id=$1 AND institution_id=$2', [id, principal.inst])).rows[0]; if (!r) throw _nf('No such proposal');
      if (r.status !== 'proposed') throw _conf('Already decided', 'already_decided'); if (r.proposed_by === principal.userRef) throw forbidden('A different administrator must decide this proposal', 'separation_of_duties');
      await ctx.db.query('UPDATE detector_calibrations SET status=$1, decided_by=$2, decided_at=$3 WHERE id=$4', [approve ? 'approved' : 'rejected', principal.userRef, ctx.nowIso(), id]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: approve ? 'calibration.approved' : 'calibration.rejected', targetType: 'rule', targetId: r.rule_ref, details: { to: r.to_threshold, note } });
      return { status: approve ? 'approved' : 'rejected', suggestedPolicyChange: approve ? { rule: r.rule_ref, minConfidence: r.to_threshold, how: 'Apply through the policy editor; this decision does not change any running policy.' } : null };
    },
  }),
);
