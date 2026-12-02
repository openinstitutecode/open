import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { projectRoot, recordRun } from './_util.js';

export const SINKS = [
  { id: 'innerHTML_assignment', re: /\.(?:innerHTML|outerHTML)\s*=(?!=)/g, sev: 'high', why: 'assigns markup; any untrusted value becomes script' },
  { id: 'insertAdjacentHTML', re: /\.insertAdjacentHTML\s*\(/g, sev: 'high', why: 'inserts markup' },
  { id: 'document_write', re: /document\.write(?:ln)?\s*\(/g, sev: 'high', why: 'writes markup into the page' },
  { id: 'eval', re: /\beval\s*\(|new Function\s*\(/g, sev: 'high', why: 'runs a string as code' },
  { id: 'inline_handler', re: /\son[a-z]+\s*=\s*["']/gi, sev: 'medium', why: 'inline event handler blocks a strict CSP' },
  { id: 'javascript_url', re: /(?:href|src)\s*=\s*["']\s*javascript:/gi, sev: 'high', why: 'script URL' },
];

export default defineService(
  { code: 'PRO-B6-SEC-003', key: 'b6XssScan', name: 'Static Console XSS Scan', status: 'built' },
  (ctx) => ({
    scanText(text) { const out = []; String(text).split('\n').forEach((line, i) => { for (const s of SINKS) { s.re.lastIndex = 0; if (s.re.test(line) && !/\/\/\s*xss-reviewed/.test(line)) out.push({ line: i + 1, sink: s.id, severity: s.sev, why: s.why, code: line.trim().slice(0, 100) }); } }); return out; },
    /** Scans the shipped consoles and clients. A line may be marked `// xss-reviewed` after a human checked that the value is escaped. */
    async scan({ root = projectRoot(), dirs = ['public'] } = {}) {
      const findings = []; const walk = (d) => { if (!fs.existsSync(d)) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|html)$/.test(e.name)) for (const f of this.scanText(fs.readFileSync(p, 'utf8'))) findings.push({ file: path.relative(root, p), ...f }); } }; for (const d of dirs) walk(path.join(root, d));
      await recordRun(ctx, 'xss_scan', findings.filter((f) => f.severity === 'high').map((f) => ({ kind: f.sink, detail: `${f.file}:${f.line}` })), 'system'); return { ok: !findings.some((f) => f.severity === 'high'), total: findings.length, findings };
    },
  }),
);
