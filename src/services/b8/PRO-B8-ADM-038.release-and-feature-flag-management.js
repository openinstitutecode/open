import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-038', key: 'b8AdmReleases', name: "Release and Feature-Flag Management", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    async overview(p) { need(ctx, p, 'config.manage', 'admin.console'); const rel = await rows(ctx, 'SELECT version,git_sha,deployed_by,deployed_at,status,previous_version FROM b7_releases ORDER BY deployed_at DESC LIMIT 10'); const flags = await rows(ctx, 'SELECT name,enabled,rollout_pct,description,updated_by,updated_at FROM b6_flags ORDER BY name'); return { releases: rel, current: rel.find((r) => r.status === 'deployed') || null, flags: flags.map((f) => ({ name: f.name, enabled: !!Number(f.enabled), rolloutPct: Number(f.rollout_pct), description: f.description, updatedBy: f.updated_by, updatedAt: f.updated_at, partial: !!Number(f.enabled) && Number(f.rollout_pct) < 100 })) }; },
    /** Flags that switch monitoring on or off for candidates need a reason and are recorded as an administrative change. */
    async setFlag(p, name, { enabled, rolloutPct = 100, reason }) { need(ctx, p, 'config.manage'); const f = await one(ctx, 'SELECT * FROM b6_flags WHERE name=$1', [name]); if (!f) throw notFound('No such flag'); if (typeof enabled !== 'boolean') throw badRequest('enabled must be true or false'); if (!Number.isInteger(rolloutPct) || rolloutPct < 0 || rolloutPct > 100) throw badRequest('rolloutPct must be 0 to 100'); if (String(reason || '').trim().length < 10) throw badRequest('Give a reason (at least 10 characters)'); await ctx.db.query('UPDATE b6_flags SET enabled=$1, rollout_pct=$2, updated_by=$3, updated_at=$4 WHERE name=$5', [enabled ? 1 : 0, rolloutPct, p.userRef, nowIso(ctx), name]); await put(ctx, 'b8_admin_changes', { actor: p.userRef, area: 'flag', target: name, before: { enabled: !!Number(f.enabled), rolloutPct: Number(f.rollout_pct) }, after: { enabled, rolloutPct }, note: reason, at: nowIso(ctx) }); return { name, enabled, rolloutPct }; },
  }),
);
