import { defineService } from '../../kernel/define.js';
import { loadIncident } from '../../kernel/loaders.js';
import { forbidden } from '../../kernel/errors.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B6-INC-005', key: 'b6EvidenceCompleteness', name: 'Evidence Completeness Validation', status: 'built' },
  (ctx) => ({
    /** What a reviewer needs before deciding, derived from the case itself. Each missing item names what to do about it. */
    async check(principal, incidentId) {
      if (!ctx.svc.rbac.hasPermission(principal, 'incident.review') && !ctx.svc.rbac.hasPermission(principal, 'incident.manage')) throw forbidden('incident.review required');
      const inc = await loadIncident(ctx, incidentId, principal.inst); const missing = []; const have = [];
      const q = async (sql, p) => (await ctx.db.query(sql, p)).rows; const note = (ok, code, hint) => (ok ? have.push(code) : missing.push({ code, hint }));
      const links = await q('SELECT ref_type, ref_id FROM incident_links WHERE incident_id=$1', [incidentId]); const ev = links.filter((l) => l.ref_type === 'event'); const evid = links.filter((l) => l.ref_type === 'evidence');
      note(links.length > 0, 'linked_material', 'Link at least one event, alert or evidence item to the case.');
      const sess = (await q('SELECT policy_hash, policy_snapshot, started_at FROM proctoring_sessions WHERE id=$1', [inc.session_id]))[0]; note(!!sess?.policy_hash && !!sess?.policy_snapshot, 'policy_snapshot', 'The policy in force for this attempt is missing from the session record.');
      note(!!(await q('SELECT 1 AS x FROM consents WHERE session_id=$1 LIMIT 1', [inc.session_id]))[0], 'consent_record', 'No notice acknowledgement is recorded for this session.');
      if (inc.classification === 'integrity_concern') {
        note(ev.length > 0 || links.some((l) => l.ref_type === 'alert'), 'triggering_event', 'An integrity concern needs the event or alert that raised it.');
        const sealed = []; for (const e of evid) { const r = (await q('SELECT state, legal_hold, size_bytes FROM proctoring_evidence WHERE id=$1', [e.ref_id]))[0]; if (!r) { missing.push({ code: 'evidence_missing', hint: `Linked evidence ${e.ref_id} no longer exists.` }); continue; } if (r.state === 'deleted' || r.state === 'delete_failed') missing.push({ code: 'evidence_deleted', hint: `Evidence ${e.ref_id} was deleted; place a legal hold on future evidence or record why it is unavailable.` }); else if (r.state !== 'sealed') missing.push({ code: 'evidence_unsealed', hint: `Evidence ${e.ref_id} was never sealed (upload incomplete).` }); else sealed.push(e.ref_id); }
        note(sealed.length > 0, 'sealed_evidence', 'No sealed, verifiable evidence is linked; attach a snapshot, recording or screen capture covering the event.');
        const ids = (await q("SELECT status FROM identity_checks WHERE session_id=$1 ORDER BY rowid DESC LIMIT 1", [inc.session_id]).catch(async () => q('SELECT status FROM identity_checks WHERE session_id=$1 LIMIT 1', [inc.session_id])))[0]; note(!!ids && ['passed', 'manual_passed'].includes(ids.status), 'identity_confirmed', 'Identity was not confirmed for this attempt; the concern may be about who sat the exam.');
      }
      const decided = (await q("SELECT 1 AS x FROM proctoring_incident_reviews WHERE incident_id=$1 AND kind='finding' LIMIT 1", [incidentId]))[0]; if (decided) note(true, 'finding_recorded', ''); const age = sess?.started_at ? Math.floor((ctx.clock.now() - ms(sess.started_at)) / 86400000) : null;
      return { incidentId, complete: missing.length === 0, have, missing, sessionAgeDays: age };
    },
  }),
);
