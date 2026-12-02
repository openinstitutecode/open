import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { projectRoot, recordRun } from './_util.js';

/** Patterns that mean "real person or real credential" in a fixture or seed file. */
export const PATTERNS = [
  { id: 'email', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, why: 'real-looking e-mail address' },
  { id: 'kenyan_phone', re: /(?:\+?254|\b0)[17]\d{8}\b/g, why: 'real-looking Kenyan phone number' },
  { id: 'national_id', re: /\bID(?:\s*No\.?|:)?\s*\d{7,8}\b/gi, why: 'national ID number' },
  { id: 'private_key', re: /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/g, why: 'private key' },
  { id: 'aws_key', re: /\bAKIA[0-9A-Z]{16}\b/g, why: 'cloud access key' },
  { id: 'prod_host', re: /https?:\/\/[a-z0-9.-]*measur\.(?:ac\.ke|co\.ke|edu)[^\s'"]*/gi, why: 'production host name' },
];
const SKIP = new Set(['node_modules', '.git']);
/** Values that are plainly made up: reserved example/test domains, one-letter domains, and numbers with runs of identical digits or counting sequences. */
export const synthetic = (rule, v) => { if (rule === 'email') { const d = v.split('@')[1].toLowerCase(); return /(^|\.)(example|test|invalid|local|localhost)(\.[a-z]+)?$/.test(d) || /^x\.org$|^example\.(com|org|net)$/.test(d) || d.split('.')[0].length <= 1 || /\.example\./.test(d); } if (rule === 'kenyan_phone') return /(\d)\1{2,}/.test(v) || /12345/.test(v); return false; };

export default defineService(
  { code: 'PRO-B6-SEC-026', key: 'b6TestDataIsolation', name: 'Test Environment Data Isolation', status: 'built' },
  (ctx) => ({
    scanText(text) { const out = []; const body = String(text).split('\n').filter((l) => !l.includes('synthetic-fixture')).join('\n'); for (const p of PATTERNS) for (const m of body.matchAll(p.re)) { if (synthetic(p.id, m[0])) continue; out.push({ rule: p.id, why: p.why, sample: m[0].slice(0, 6) + '…' }); } return out; },
    /** Scans tests/, fixtures and seed files. Samples are truncated so the report itself does not leak what it finds. */
    async scan({ root = projectRoot(), dirs = ['tests', 'fixtures', 'seeds', 'portal-reference'] } = {}) {
      const findings = []; const walk = (d) => { if (!fs.existsSync(d)) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (SKIP.has(e.name)) continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|mjs|json|csv|sql|txt|md|ya?ml)$/.test(e.name)) for (const f of this.scanText(fs.readFileSync(p, 'utf8'))) findings.push({ file: path.relative(root, p), ...f }); } };
      for (const d of dirs) walk(path.join(root, d)); await recordRun(ctx, 'test_data_isolation', findings.map((f) => ({ kind: f.rule, detail: f.file })), 'system'); return { ok: findings.length === 0, findings };
    },
    /** A database that contains real candidate rows must not be the test database: a test run is refused when the target holds sessions from outside the test institution. */
    async assertTestDatabase(db = ctx.db) { const r = (await db.query("SELECT COUNT(*) AS n FROM proctoring_sessions WHERE institution_id <> 'measur'")).rows[0]; return { ok: Number(r.n) === 0, foreignInstitutionSessions: Number(r.n) }; },
  }),
);
