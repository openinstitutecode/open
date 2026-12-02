import { defineService } from '../../kernel/define.js';
import { need, incidentFor, rows, one } from './_b8.js';
import { conflict } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-B8-REV-004', key: 'b8RevConflicts', name: 'Conflict-of-Interest Declaration (with detection)', status: 'ui_untested', limitations: 'Detection and the refusal of a false "no conflict" declaration are tested through the API; the declaration page was NOT opened in a browser. Relationships the system cannot see (family, friendship) still depend on the reviewer.' },
  (ctx) => ({
    /** Relationships the record itself shows between this reviewer and the case. */
    async detect(p, incidentId) {
      need(ctx, p, 'incident.coi'); const inc = await incidentFor(ctx, p, incidentId); const found = []; const u = p.userRef;
      if (inc.opened_by === u) found.push({ kind: 'opened_case', detail: 'You opened this case.' });
      if (inc.assignee === u && inc.status === 'open') found.push({ kind: 'preassigned', detail: 'You are the assignee before any independent screening.' });
      if (await one(ctx, 'SELECT 1 AS x FROM invigilator_assignments WHERE session_id=$1 AND invigilator=$2', [inc.session_id, u])) found.push({ kind: 'invigilated_session', detail: 'You were assigned to invigilate this session.' });
      if (await one(ctx, 'SELECT 1 AS x FROM invigilator_notes WHERE session_id=$1 AND author=$2', [inc.session_id, u])) found.push({ kind: 'wrote_notes', detail: 'You wrote notes on this session.' });
      if (await one(ctx, 'SELECT 1 AS x FROM warnings WHERE session_id=$1 AND sent_by=$2', [inc.session_id, u])) found.push({ kind: 'sent_warning', detail: 'You sent a warning to this candidate during the attempt.' });
      if (await one(ctx, 'SELECT 1 AS x FROM bookmarks WHERE session_id=$1 AND author=$2', [inc.session_id, u])) found.push({ kind: 'bookmarked_evidence', detail: 'You bookmarked material in this session.' });
      if (await one(ctx, "SELECT 1 AS x FROM proctoring_incident_reviews WHERE incident_id=$1 AND actor=$2 AND kind IN ('finding','decision')", [incidentId, u])) found.push({ kind: 'prior_decision', detail: 'You already recorded a finding or decision on this case.' });
      if (p.userRef === inc.student_ref) found.push({ kind: 'is_the_candidate', detail: 'You are the candidate.' });
      return { incidentId, reviewer: u, conflicts: found, hasConflict: found.length > 0 };
    },
    /** A "no conflict" declaration is refused when the record shows one; the reviewer must declare it (which bars them from the case). The immutable declaration itself is the Batch 5 service. */
    async declare(p, incidentId, { hasConflict, detail }) {
      const d = await this.detect(p, incidentId);
      if (hasConflict === false && d.hasConflict) throw conflict('The case record shows a relationship that must be declared', 'detected_conflict', { conflicts: d.conflicts });
      const r = await ctx.svc.b5Coi.declare(p, incidentId, { hasConflict, detail: hasConflict && (!detail || String(detail).trim().length < 10) ? d.conflicts.map((c) => c.detail).join(' ') : detail });
      return { ...r, detected: d.conflicts };
    },
    async mine(p) { need(ctx, p, 'incident.coi'); return rows(ctx, 'SELECT incident_id, has_conflict, at FROM b5_coi_declarations WHERE reviewer=$1 ORDER BY at DESC LIMIT 200', [p.userRef]); },
  }),
);
