import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { projectRoot, recordRun } from './_util.js';

export const RULES = [
  { id: 'private_key', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ }, { id: 'aws_access_key', re: /\bAKIA[0-9A-Z]{16}\b/ }, { id: 'bearer_jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { id: 'assignment_secret', re: /\b(?:secret|password|passwd|api[_-]?key|token)\b\s*[:=]\s*['"][A-Za-z0-9+/_=-]{16,}['"]/i }, { id: 'connection_string_password', re: /\b(?:postgres(?:ql)?|mysql|smtp|amqp):\/\/[^\s:@/]+:[^\s@/]{4,}@/i },
];
const ALLOW = /(example|user:pass|placeholder|changeme|x{8,}|test|dummy|\bj{10,}|\bt{10,}|\bw{10,})/i;

export default defineService(
  { code: 'PRO-B6-SEC-009', key: 'b6SecretScan', name: 'Secret Leakage Detection', status: 'built' },
  (ctx) => ({
    scanText(text) { const out = []; String(text).split('\n').forEach((line, i) => { for (const r of RULES) if (r.re.test(line) && !ALLOW.test(line)) out.push({ rule: r.id, line: i + 1 }); }); return out; },
    /** Source, configuration and logs-in-repo. Reports file, line and rule only, never the value. */
    async scan({ root = projectRoot(), dirs = ['src', 'public', 'scripts', 'deploy', 'migrations', 'docs'], extraFiles = ['.env', '.env.example', 'package.json'] } = {}) {
      const findings = []; const check = (p) => { for (const f of this.scanText(fs.readFileSync(p, 'utf8'))) findings.push({ file: path.relative(root, p), ...f }); };
      const walk = (d) => { if (!fs.existsSync(d)) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|mjs|html|json|sql|sh|md|ya?ml|env|txt)$/.test(e.name) || e.name === 'Dockerfile') check(p); } };
      for (const d of dirs) walk(path.join(root, d)); for (const f of extraFiles) if (fs.existsSync(path.join(root, f))) check(path.join(root, f)); await recordRun(ctx, 'secret_scan', findings.map((f) => ({ kind: f.rule, detail: `${f.file}:${f.line}` })), 'system'); return { ok: findings.length === 0, findings };
    },
    /** Same rules on a log line before it is stored or exported (diagnostic export uses this). */
    redactLine(line) { let s = String(line); for (const r of RULES) s = s.replace(new RegExp(r.re.source, r.re.flags.includes('i') ? 'gi' : 'g'), '[secret removed]'); return s; },
  }),
);
