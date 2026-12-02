import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { projectRoot, recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B6-UX-018', key: 'b6ClientSecrets', name: 'Client Bundle Secret Prevention', status: 'built' },
  (ctx) => ({
    /** The values that must never reach a browser: this deployment's own secrets and keys, compared literally against every shipped file, plus pattern-based detection. */
    secretValues() { const c = ctx.config; return [c.jwt?.secret, c.tokenSecret, c.webhook?.secret, c.media?.external?.apiSecret, c.media?.external?.apiKey, ...Object.values(c.keys || {}).map((k) => Buffer.from(k).toString('base64'))].filter((v) => typeof v === 'string' && v.length >= 16); },
    async scan({ root = projectRoot(), dir = 'public' } = {}) {
      const findings = []; const secrets = this.secretValues(); const walk = (d) => { if (!fs.existsSync(d)) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { walk(p); continue; } const txt = fs.readFileSync(p, 'utf8'); const rel = path.relative(root, p);
        if (secrets.some((s) => txt.includes(s))) findings.push({ file: rel, kind: 'configured_secret_value_present' }); for (const f of ctx.svc.b6SecretScan.scanText(txt)) findings.push({ file: rel, kind: f.rule, line: f.line });
        if (/process\.env\.PROCTOR_(?:JWT|TOKEN|WEBHOOK|KEYS|ACTIVE)/.test(txt)) findings.push({ file: rel, kind: 'server_env_reference_in_client' }); } };
      walk(path.join(root, dir)); await recordRun(ctx, 'client_secret_scan', findings.map((f) => ({ kind: f.kind, detail: f.file })), 'system'); return { ok: findings.length === 0, scanned: dir, findings };
    },
    /** Response-side guard: the API config endpoint may expose only these keys to a client. */
    publicConfig() { return { institution: ctx.config.institutionId, apiBase: ctx.config.publicBaseUrl || null, videoProvider: ctx.config.media?.provider || 'p2p' }; },
  }),
);
