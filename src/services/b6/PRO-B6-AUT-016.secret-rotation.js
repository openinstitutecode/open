import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, notFound } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';
import { auditAs, fingerprint, need } from './_util.js';

export const NAMES = ['jwt', 'webhook'];

export default defineService(
  { code: 'PRO-B6-AUT-016', key: 'b6SecretRotation', name: 'Secret Rotation Support', status: 'built' },
  (ctx) => {
    const mem = { jwt: new Map(), webhook: new Map() }; // fingerprint -> { secret, retireAt }
    const prune = () => { const now = ctx.clock.now(); for (const m of Object.values(mem)) for (const [k, v] of m) if (v.retireAt && now >= v.retireAt) m.delete(k); };
    // secrets the operator injected for an overlap window survive a restart through the environment
    for (const [name, env] of [['jwt', 'PROCTOR_JWT_SECRET_NEXT'], ['webhook', 'PROCTOR_WEBHOOK_SECRET_NEXT'], ['jwt', 'PROCTOR_JWT_SECRET_PREVIOUS'], ['webhook', 'PROCTOR_WEBHOOK_SECRET_PREVIOUS']]) { const v = process.env[env]; if (v && v.length >= 32) mem[name].set(fingerprint(v), { secret: v, retireAt: null }); }
    return {
      /** Secrets accepted IN ADDITION to the configured one. Callers (token and webhook verification) try each, so a rotation needs no downtime. */
      candidates(name) { prune(); return [...(mem[name]?.values() || [])].map((v) => v.secret); },
      /** Step 1: the new secret is accepted alongside the old one. Only a fingerprint is stored; the secret itself lives in memory (and in the environment, for restarts). */
      async stage(principal, name, secret) {
        need(ctx, principal, 'security.manage'); if (!NAMES.includes(name)) throw badRequest(`name must be one of ${NAMES.join(', ')}`);
        if (typeof secret !== 'string' || secret.length < 32) throw badRequest('secret must be at least 32 characters'); const fp = fingerprint(secret);
        const cur = name === 'jwt' ? ctx.config.jwt.secret : ctx.config.webhook.secret; if (fingerprint(cur) === fp) throw conflict('this is already the active secret', 'same_secret');
        mem[name].set(fp, { secret, retireAt: null });
        await ctx.db.query("INSERT INTO b6_secret_rotations (id,name,state,fingerprint,staged_at,actor) VALUES ($1,$2,'staged',$3,$4,$5)", [uuid(), name, fp, iso(ctx.clock.now()), principal.userRef]);
        await auditAs(ctx, principal, 'secret.stage', 'secret', name, { fingerprint: fp }); return { name, fingerprint: fp, state: 'staged', accepting: this.candidates(name).length + 1 };
      },
      /** Step 2: the operator has switched issuers to the new secret and restarted with it as primary; the OLD one stays accepted for `overlapMinutes`, then stops. */
      async activate(principal, name, fp, { overlapMinutes = 60 } = {}) {
        need(ctx, principal, 'security.manage'); const row = (await ctx.db.query("SELECT * FROM b6_secret_rotations WHERE name=$1 AND fingerprint=$2 AND state='staged'", [name, fp])).rows[0]; if (!row) throw notFound('no staged secret with that fingerprint');
        const now = ctx.clock.now(); const retire = now + Math.min(Math.max(1, overlapMinutes), 1440) * 60000;
        await ctx.db.query("UPDATE b6_secret_rotations SET state='active', activated_at=$1, retire_after=$2 WHERE id=$3", [iso(now), iso(retire), row.id]);
        for (const [k, v] of mem[name]) if (k !== fp && !v.retireAt) v.retireAt = retire; await auditAs(ctx, principal, 'secret.activate', 'secret', name, { fingerprint: fp, overlapMinutes }); return { name, activeFingerprint: fp, oldAcceptedUntil: iso(retire) };
      },
      async retire(principal, name, fp) {
        need(ctx, principal, 'security.manage'); mem[name].delete(fp); const r = await ctx.db.query("UPDATE b6_secret_rotations SET state='retired', retired_at=$1 WHERE name=$2 AND fingerprint=$3 AND state<>'retired'", [iso(ctx.clock.now()), name, fp]);
        if (!r.rowCount) throw notFound('no such rotation entry'); await auditAs(ctx, principal, 'secret.retire', 'secret', name, { fingerprint: fp }); return { retired: true };
      },
      async status() { prune(); return (await ctx.db.query('SELECT name, state, fingerprint, staged_at, activated_at, retire_after, retired_at FROM b6_secret_rotations ORDER BY staged_at DESC LIMIT 100')).rows; },
    };
  },
);
