import fs from 'node:fs';
import { defineService } from '../../kernel/define.js';
import { fingerprint } from './_util.js';

export const SECRET_VARS = ['PROCTOR_JWT_SECRET', 'PROCTOR_TOKEN_SECRET', 'PROCTOR_WEBHOOK_SECRET', 'PROCTOR_KEYS', 'DATABASE_URL', 'VIDEO_API_SECRET', 'PROCTOR_VIDEO_API_SECRET', 'PROCTOR_SMTP_URL'];

/** Resolves NAME_FILE variables into NAME. Pure; also used at process start-up before any service exists. */
export function resolveSecretEnv(env = process.env, { readFile = fs.readFileSync, stat = fs.statSync } = {}) {
      const out = { ...env }; const problems = []; const sources = {};
      for (const name of SECRET_VARS) {
        const file = env[`${name}_FILE`]; if (!file) { if (env[name]) sources[name] = 'environment'; continue; } if (env[name]) { problems.push(`${name} is set both directly and through ${name}_FILE; use one`); continue; }
        try { const mode = stat(file).mode & 0o777; if (mode & 0o077 && env.PROCTOR_SECRET_FILE_ALLOW_LOOSE !== '1') { problems.push(`${file} is readable by group or others (mode ${mode.toString(8)})`); continue; } const v = String(readFile(file, 'utf8')).replace(/\r?\n$/, ''); if (!v) { problems.push(`${file} is empty`); continue; } out[name] = v; sources[name] = 'file'; } catch (e) { problems.push(`${name}_FILE: ${String(e.message).slice(0, 80)}`); }
      }
      return { env: out, problems, sources };
    }

export default defineService(
  { code: 'PRO-B6-DEP-011', key: 'b6SecretInjection', name: 'Secret Injection', status: 'built' },
  () => ({
    /** Resolves `NAME_FILE=/run/secrets/x` style variables (Docker/Kubernetes secrets) into NAME, refusing world/group-readable files and values with trailing newlines mistakes. Pure: returns a new environment. */
    resolve(env, opts) { return resolveSecretEnv(env, opts); },
    /** What is configured and where it came from, without values (a fingerprint lets two hosts be compared without revealing anything). */
    report(env = process.env) { const r = this.resolve(env); return { ok: r.problems.length === 0, problems: r.problems, secrets: SECRET_VARS.map((n) => ({ name: n, present: !!r.env[n], source: r.sources[n] || null, fingerprint: r.env[n] ? fingerprint(r.env[n]) : null })) }; },
  }),
);
