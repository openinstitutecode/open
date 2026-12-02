import { defineService } from '../../kernel/define.js';
import { need, incidentFor, linksOf, rows, pageOf, paged, localHour, round } from './_b8.js';
import { ms } from '../../kernel/util.js';

export const BURST = { count: 10, windowMs: 600000 };
export default defineService(
  { code: 'PRO-B8-REV-009', key: 'b8RevAccessAudit', name: 'Evidence Access Audit Viewer', status: 'ui_untested', limitations: 'Access listing, flags and summaries are tested through the API with seeded access logs; the viewer page was NOT opened in a browser.' },
  (ctx) => ({
    /** Who looked at what, with the reasons a person should look twice: refused attempts, no stated purpose, hours outside 06:00-22:00 local, and bursts of opens by one person. */
    async forIncident(p, incidentId, q = {}) {
      need(ctx, p, 'review.workspace', 'audit.view'); const inc = await incidentFor(ctx, p, incidentId); const pg = pageOf(q);
      const ids = new Set((await linksOf(ctx, incidentId)).filter((l) => l.ref_type === 'evidence').map((l) => l.ref_id)); for (const e of await rows(ctx, 'SELECT id FROM proctoring_evidence WHERE session_id=$1', [inc.session_id])) ids.add(e.id);
      let logs = []; for (const id of ids) logs.push(...await rows(ctx, 'SELECT evidence_id,actor,role,action,purpose,allowed,at FROM proctoring_evidence_access_logs WHERE evidence_id=$1', [id]));
      logs.sort((a, b) => ms(a.at) - ms(b.at)); if (q.actor) logs = logs.filter((l) => l.actor === q.actor); if (q.action) logs = logs.filter((l) => l.action === q.action); if (q.from) logs = logs.filter((l) => ms(l.at) >= ms(q.from)); if (q.to) logs = logs.filter((l) => ms(l.at) <= ms(q.to));
      const byActor = new Map(); for (const l of logs) (byActor.get(l.actor) || byActor.set(l.actor, []).get(l.actor)).push(ms(l.at)); const burst = new Set(); for (const [a, ts] of byActor) for (let i = 0; i + BURST.count - 1 < ts.length; i++) if (ts[i + BURST.count - 1] - ts[i] <= BURST.windowMs) burst.add(a);
      const flagged = logs.map((l) => { const flags = []; if (!Number(l.allowed)) flags.push('refused'); if (!l.purpose || String(l.purpose).trim().length < 5) flags.push('no_purpose'); const h = localHour(ms(l.at)); if (h < 6 || h >= 22) flags.push('outside_hours'); if (burst.has(l.actor)) flags.push('burst'); return { evidenceId: l.evidence_id, actor: l.actor, role: l.role, action: l.action, purpose: l.purpose, allowed: !!Number(l.allowed), at: ms(l.at), flags }; });
      const summary = [...byActor.keys()].map((a) => { const mine = flagged.filter((f) => f.actor === a); return { actor: a, accesses: mine.length, refused: mine.filter((f) => !f.allowed).length, flagged: mine.filter((f) => f.flags.length).length }; }).sort((x, y) => y.flagged - x.flagged || y.accesses - x.accesses);
      return { incidentId, evidenceItems: ids.size, ...paged(flagged.reverse(), pg), summary, flaggedShare: round(flagged.length ? flagged.filter((f) => f.flags.length).length / flagged.length : 0, 2) };
    },
  }),
);
