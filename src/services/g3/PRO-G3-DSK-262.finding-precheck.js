import { defineService } from '../../kernel/define.js';
import { need, incidentFor, one, rows, put, nowIso, ms, oneOfList } from './_g3.js';

const FINDINGS = ['substantiated', 'unsubstantiated', 'inconclusive', 'technically_invalid'];

export default defineService(
  {
    code: 'PRO-G3-DSK-262',
    key: 'g3SupFindingPrecheck',
    name: 'Finding Pre-Check',
    status: 'ui_untested',
    limitations:
      'Combines the ordinary finding rules with three more checks: that the decider has opened the evidence, read the explanation and that reasons are long enough. Each run is recorded. It cannot judge whether the reasons are good.',
  },
  (ctx) => ({
    async run(p, incidentId, { finding, rationale = '' } = {}) {
      need(ctx, p, 'finding.record', 'incident.review');
      oneOfList(finding, FINDINGS, 'finding');
      const inc = await incidentFor(ctx, p, incidentId);
      const base = await ctx.svc.b8InvFinding.check(p, incidentId, finding);
      const checks = base.problems.map((x) => ({
        key: x.code,
        ok: false,
        soft: !!x.soft,
        detail: x.detail,
      }));
      const add = (key, ok, detail, soft = false) => checks.push({ key, ok, soft, detail });

      const linked = await rows(
        ctx,
        "SELECT ref_id FROM incident_links WHERE incident_id=$1 AND ref_type='evidence'",
        [incidentId],
      );
      if (linked.length && finding === 'substantiated') {
        const ids = linked.map((l) => l.ref_id);
        const opened = await rows(
          ctx,
          `SELECT DISTINCT evidence_id FROM proctoring_evidence_access_logs WHERE actor=$1 AND allowed=1 AND evidence_id IN (${ids.map((_, i) => `$${i + 2}`).join(',')})`,
          [p.userRef, ...ids],
        );
        const unopened = ids.length - opened.length;
        add(
          'evidence_opened',
          unopened === 0,
          unopened
            ? `You have not opened ${unopened} of the ${ids.length} linked evidence item${ids.length === 1 ? '' : 's'}.`
            : 'You opened all the linked evidence.',
        );
      }
      const exp = await one(
        ctx,
        "SELECT COUNT(*) AS n FROM proctoring_incident_reviews WHERE incident_id=$1 AND kind='explanation'",
        [incidentId],
      );
      const due = inc.explanation_due_at ? ms(inc.explanation_due_at) : null;
      if (Number(exp.n) > 0) {
        const viewed = await one(
          ctx,
          "SELECT COUNT(*) AS n FROM proctoring_audit_logs WHERE actor=$1 AND action='explanation.view' AND target_id=$2",
          [p.userRef, incidentId],
        );
        add(
          'explanation_read',
          Number(viewed.n) > 0,
          Number(viewed.n)
            ? 'You have read the explanation.'
            : 'The candidate sent an explanation. Read it first.',
        );
      } else if (due !== null && due <= ctx.clock.now())
        add('explanation_none', true, 'The window closed and no explanation was sent.', true);
      const len = String(rationale).trim().length;
      add(
        'reasons_length',
        len >= 30,
        len >= 30
          ? 'Your reasons are long enough.'
          : `Your reasons are ${len} characters. At least 30 are needed.`,
      );

      const hard = checks.filter((c) => !c.ok && !c.soft);
      const ok = hard.length === 0;
      await put(ctx, 'g3_finding_prechecks', {
        incident_id: incidentId,
        actor: p.userRef,
        finding,
        ok: ok ? 1 : 0,
        problems: hard.map((c) => c.detail),
        at: nowIso(ctx),
      });
      return {
        incidentId,
        finding,
        ok,
        checks,
        blockers: hard.map((c) => c.detail),
        softWarnings: checks.filter((c) => !c.ok && c.soft).map((c) => c.detail),
      };
    },

    /** Saves the finding only when every hard check passes. */
    async record(p, incidentId, { finding, rationale } = {}) {
      const r = await this.run(p, incidentId, { finding, rationale });
      if (!r.ok) return { recorded: false, ...r };
      const out = await ctx.svc.b8InvFinding.record(p, incidentId, { finding, rationale });
      return { recorded: true, ...r, result: out };
    },
  }),
);
