import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { lockdownOf } from './_lockdown.js';
import { pj } from '../../kernel/util.js';

export const normalise = (n) => String(n).toLowerCase().split(/[\\/]/).pop().replace(/\.(exe|app|bin)$/, '').trim();

export default defineService(
  { code: 'PRO-SEB-012', key: 'prohibitedApps', name: 'Prohibited Application Policy', status: 'blackbox',
    limitations: 'Process-name comparison against the policy list is tested with reported lists. A browser cannot list processes: this needs SEB or a native agent to report them, and a hostile client can omit entries. Not run with a real client.', },
  (ctx) => ({
    async evaluate(session, { processes }) {
      if (!Array.isArray(processes) || processes.length > 500 || processes.some((p) => typeof p !== 'string' || p.length > 260)) throw badRequest('processes must be a list of at most 500 names');
      const l = lockdownOf(session);
      const banned = new Set((l.prohibitedApps || []).map(normalise));
      const exempt = new Set((l.assistiveAllowances || []).map(normalise));
      const seen = new Set((await ctx.db.query("SELECT payload FROM proctoring_events WHERE session_id=$1 AND type='prohibited_app_detected'", [session.id])).rows.map((r) => pj(r.payload).app));
      const found = [...new Set(processes.map(normalise))].filter((p) => banned.has(p) && !exempt.has(p));
      const fresh = found.filter((p) => !seen.has(p));
      for (const app of fresh) await ctx.record(session.id, { type: 'prohibited_app_detected', source: 'server:prohibited-apps', payload: { app } });
      return { clean: found.length === 0, detected: found, newlyRecorded: fresh };
    },
  }),
);
