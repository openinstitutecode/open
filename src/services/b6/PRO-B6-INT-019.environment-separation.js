import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { iso, j, pj } from '../../kernel/util.js';
import { auditAs, fingerprint, need } from './_util.js';

export const ENVS = ['development', 'test', 'staging', 'production'];
const SECRETS = (c) => ({ jwt: c.jwt.secret, token: c.tokenSecret, webhook: c.webhook.secret });

export default defineService(
  { code: 'PRO-B6-INT-019', key: 'b6EnvSeparation', name: 'Environment Separation', status: 'built' },
  (ctx) => ({
    currentEnv() { const e = String(process.env.PROCTOR_ENV || process.env.NODE_ENV || 'development').toLowerCase(); return ENVS.includes(e) ? e : e === 'prod' ? 'production' : 'development'; },
    fingerprints(config = ctx.config) { return Object.fromEntries(Object.entries(SECRETS(config)).map(([k, v]) => [k, fingerprint(v)])); },
    /** Records which secrets (by fingerprint only) this environment uses. Any other environment sharing one is reported: a staging box must never hold a production secret. */
    async declare(principal, env = this.currentEnv()) {
      need(ctx, principal, 'security.manage'); if (!ENVS.includes(env)) throw badRequest(`env must be one of ${ENVS.join(', ')}`);
      await ctx.db.query('DELETE FROM b6_environments WHERE env=$1', [env]); await ctx.db.query('INSERT INTO b6_environments (env,secret_fingerprints,declared_by,declared_at) VALUES ($1,$2,$3,$4)', [env, j(this.fingerprints()), principal.userRef, iso(ctx.clock.now())]); await auditAs(ctx, principal, 'env.declare', 'environment', env, {}); return { env, secrets: Object.keys(this.fingerprints()) };
    },
    async check() {
      const rows = (await ctx.db.query('SELECT env, secret_fingerprints FROM b6_environments')).rows.map((r) => ({ env: r.env, fp: pj(r.secret_fingerprints, {}) })); const findings = [];
      for (let i = 0; i < rows.length; i++) for (let k = i + 1; k < rows.length; k++) for (const name of Object.keys(rows[i].fp)) if (rows[i].fp[name] && rows[i].fp[name] === rows[k].fp[name]) findings.push({ kind: 'shared_secret', secret: name, between: [rows[i].env, rows[k].env] });
      const cfg = ctx.config; const env = this.currentEnv(); if (env !== 'production') { if (/measur\.(ac\.ke|co\.ke|edu)/.test(String(cfg.publicBaseUrl || ''))) findings.push({ kind: 'production_url_outside_production', env }); }
      if (env === 'production' && /localhost|127\.0\.0\.1/.test(String(cfg.publicBaseUrl || ''))) findings.push({ kind: 'local_url_in_production' }); return { env, declared: rows.map((r) => r.env), ok: findings.length === 0, findings };
    },
    /** Refuses a clone: restoring a production backup into a non-production database must be an explicit decision. */
    assertRestoreTarget(sourceEnv, targetEnv = this.currentEnv()) { if (sourceEnv === 'production' && targetEnv !== 'production') throw conflict('production data may not be restored into a non-production environment without anonymisation', 'prod_data_in_nonprod'); return true; },
  }),
);
