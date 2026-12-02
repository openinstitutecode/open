import { defineService } from '../../kernel/define.js';
import { need, incidentFor, linksOf, one, rows, pct, DAY } from './_b8.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-REV-002', key: 'b8RevCompleteness', name: 'Evidence Completeness Workspace', status: 'ui_untested', limitations: 'Checks are tested through the API with seeded cases; the workspace page was NOT opened in a browser.' },
  (ctx) => ({
    /** Re-verifies, at the moment the reviewer looks, what a decision would stand on: every linked item exists, sealed evidence still matches its declared digest, the session event chain is unbroken, and the record of notice, policy, identity and explanation is present. Failed critical checks are blockers. */
    async check(p, incidentId) {
      need(ctx, p, 'review.workspace'); const inc = await incidentFor(ctx, p, incidentId); const links = await linksOf(ctx, incidentId); const checks = []; const add = (code, ok, detail, critical = true) => checks.push({ code, ok: !!ok, critical, detail });
      add('linked_material', links.length > 0, links.length ? `${links.length} linked item(s)` : 'Nothing is linked to this case');
      const evs = []; for (const l of links.filter((x) => x.ref_type === 'evidence')) { const e = await one(ctx, 'SELECT id,state,size_bytes,sha256,declared_sha256,retention_until,legal_hold FROM proctoring_evidence WHERE id=$1', [l.ref_id]); if (!e) add(`evidence_${l.ref_id.slice(0, 8)}_exists`, false, 'Linked evidence no longer exists'); else evs.push(e); }
      for (const e of evs) { const tag = e.id.slice(0, 8); add(`evidence_${tag}_sealed`, e.state === 'sealed' && Number(e.size_bytes) > 0, `state ${e.state}, ${e.size_bytes ?? 0} bytes`); add(`evidence_${tag}_digest`, !!e.sha256 && !!e.declared_sha256 && e.sha256 === e.declared_sha256, e.declared_sha256 ? (e.sha256 === e.declared_sha256 ? 'digest matches the declared value' : 'digest differs from the declared value') : 'no declared digest to compare'); if (e.retention_until && ms(e.retention_until) - ctx.clock.now() < 7 * DAY) add(`evidence_${tag}_retention`, false, 'Retention ends within 7 days: place a legal hold if the case is still open', false); }
      const chain = await ctx.svc.tamperLog.verify(inc.session_id); add('event_chain_intact', chain.ok, chain.ok ? `${chain.checked} events verified` : `Chain broken at sequence ${chain.brokenAtSeq}`);
      const evLinks = links.filter((l) => l.ref_type === 'event'); let missingEv = 0; for (const l of evLinks) if (!(await one(ctx, 'SELECT 1 AS x FROM proctoring_events WHERE id=$1 AND session_id=$2', [l.ref_id, inc.session_id]))) missingEv++; add('linked_events_exist', missingEv === 0, missingEv ? `${missingEv} linked event(s) are not in this session's log` : 'all linked events found');
      const s = await one(ctx, 'SELECT policy_hash,policy_snapshot FROM proctoring_sessions WHERE id=$1', [inc.session_id]); add('policy_snapshot', !!s?.policy_hash && !!s?.policy_snapshot, 'Policy in force for the attempt');
      add('notice_acknowledged', !!(await one(ctx, 'SELECT 1 AS x FROM consents WHERE session_id=$1 LIMIT 1', [inc.session_id])), 'Candidate acknowledgement of the notice');
      if (inc.classification === 'integrity_concern') { const idc = (await rows(ctx, 'SELECT status FROM identity_checks WHERE session_id=$1', [inc.session_id])); add('identity_resolved', idc.some((r) => ['passed', 'manual_passed'].includes(r.status)), idc.length ? `identity status: ${idc.map((r) => r.status).join(', ')}` : 'no identity check on record'); add('triggering_item', links.some((l) => ['event', 'alert'].includes(l.ref_type)), 'An integrity concern needs the event or alert that raised it'); add('sealed_evidence_present', evs.some((e) => e.state === 'sealed'), 'At least one sealed evidence item supports the concern'); }
      const exp = await one(ctx, "SELECT 1 AS x FROM proctoring_incident_reviews WHERE incident_id=$1 AND kind='explanation' LIMIT 1", [incidentId]); const open = inc.explanation_due_at && ms(inc.explanation_due_at) > ctx.clock.now(); add('explanation_opportunity', !!exp || (!!inc.explanation_due_at && !open), exp ? 'candidate explanation received' : inc.explanation_due_at ? (open ? 'explanation window still open: the candidate may yet respond' : 'window offered and expired') : 'candidate has not been offered an explanation window', inc.classification === 'integrity_concern');
      const passed = checks.filter((c) => c.ok).length; const blockers = checks.filter((c) => c.critical && !c.ok).map((c) => ({ code: c.code, detail: c.detail }));
      return { incidentId, score: pct(passed, checks.length), complete: blockers.length === 0, blockers, checks };
    },
  }),
);
