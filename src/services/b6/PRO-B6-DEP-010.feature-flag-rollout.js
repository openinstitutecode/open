import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest, notFound } from '../../kernel/errors.js';
import { iso, j, pj } from '../../kernel/util.js';
import { auditAs, clean, need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-DEP-010', key: 'b6Flags', name: 'Feature-Flag Rollout', status: 'built' },
  (ctx) => {
    const cache = { at: 0, flags: new Map() };
    const load = async () => { const now = ctx.clock.now(); if (now - cache.at < 2000) return cache.flags; cache.flags = new Map((await ctx.db.query('SELECT * FROM b6_flags')).rows.map((r) => [r.name, { ...r, enabled: !!Number(r.enabled), allow: pj(r.allow, []), deny: pj(r.deny, []) }])); cache.at = now; return cache.flags; };
    return {
      /** Stable bucket 0-99 for (flag, subject): the same candidate always gets the same answer, and raising the percentage only adds people. */
      bucket(name, subject) { return crypto.createHash('sha256').update(`${name}:${subject}`).digest().readUInt32BE(0) % 100; },
      async set(principal, name, { description, enabled, rolloutPct = 100, allow = [], deny = [], owner }) {
        need(ctx, principal, 'release.manage'); if (!/^[a-z0-9._-]{3,60}$/.test(String(name))) throw badRequest('name must be 3-60 characters of a-z 0-9 . _ -'); if (!Number.isInteger(rolloutPct) || rolloutPct < 0 || rolloutPct > 100) throw badRequest('rolloutPct must be 0-100');
        const ex = (await ctx.db.query('SELECT name FROM b6_flags WHERE name=$1', [name])).rows[0]; const now = iso(ctx.clock.now()); const args = [clean(description || name, 200), enabled ? 1 : 0, rolloutPct, j(allow), j(deny), owner || principal.userRef, principal.userRef, now];
        if (ex) await ctx.db.query('UPDATE b6_flags SET description=$1, enabled=$2, rollout_pct=$3, allow=$4, deny=$5, owner=$6, updated_by=$7, updated_at=$8 WHERE name=$9', [...args, name]); else await ctx.db.query('INSERT INTO b6_flags (description,enabled,rollout_pct,allow,deny,owner,updated_by,updated_at,name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [...args, name]);
        cache.at = 0; await auditAs(ctx, principal, 'flag.set', 'flag', name, { enabled, rolloutPct }); return { name, enabled: !!enabled, rolloutPct };
      },
      /** Deny list wins, then allow list, then the switch, then the percentage. An unknown flag is OFF: a typo never turns a feature on. */
      async isEnabled(name, subject = '') { const f = (await load()).get(name); if (!f || !f.enabled) return false; if (f.deny.includes(subject)) return false; if (f.allow.includes(subject)) return true; return this.bucket(name, subject) < f.rollout_pct; },
      /** Immediate stop, independent of percentages. */
      async kill(principal, name, reason) { need(ctx, principal, 'release.manage'); const r = await ctx.db.query('UPDATE b6_flags SET enabled=0, updated_by=$1, updated_at=$2 WHERE name=$3', [principal.userRef, iso(ctx.clock.now()), name]); if (!r.rowCount) throw notFound('flag not found'); cache.at = 0; await auditAs(ctx, principal, 'flag.kill', 'flag', name, { reason: clean(reason, 150) }); return { name, enabled: false }; },
      async list() { return [...(await load()).values()].map(({ name, description, enabled, rollout_pct, owner, updated_at }) => ({ name, description, enabled, rolloutPct: Number(rollout_pct), owner, updatedAt: updated_at })); },
    };
  },
);
