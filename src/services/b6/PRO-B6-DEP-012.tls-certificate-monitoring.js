import tls from 'node:tls';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { iso, j, uuid } from '../../kernel/util.js';
import { registerHandler } from './_util.js';

export default defineService(
  { code: 'PRO-B6-DEP-012', key: 'b6TlsMonitor', name: 'TLS Certificate Monitoring', status: 'built' },
  (ctx) => {
    const evaluate = (cert, host, now) => { const problems = []; const validTo = Date.parse(cert.valid_to); const validFrom = Date.parse(cert.valid_from); const days = Math.floor((validTo - now) / 86400000); if (now < validFrom) problems.push('not yet valid'); if (days < 0) problems.push('expired'); else if (days < 14) problems.push(`expires in ${days} days`); else if (days < 30) problems.push(`expiring soon (${days} days)`);
      if (host && cert.subjectaltname !== undefined) { const names = String(cert.subjectaltname).split(',').map((s) => s.trim().replace(/^DNS:/, '')); const ok = names.some((n) => n === host || (n.startsWith('*.') && host.split('.').slice(1).join('.') === n.slice(2))); if (!ok && !/^\d+\./.test(host)) problems.push('host name is not covered by the certificate'); } return { validTo: iso(validTo), days, problems }; };
    const store = async (target, cert, ev, ok) => ctx.db.query('INSERT INTO b6_cert_checks (id,target,subject,issuer,valid_to,days_left,ok,problems,at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [uuid(), target, cert?.subject?.CN || null, cert?.issuer?.CN || null, ev?.validTo || null, ev?.days ?? null, ok ? 1 : 0, j(ev?.problems || []), iso(ctx.clock.now())]);
    const api = {
      /** Connects and reads the certificate the server actually presents (not the file on disk): this is what candidates' browsers see. Verification is on, so a chain or host failure is reported as such. */
      async checkHost(host, port = 443, { timeoutMs = 8000 } = {}) {
        if (!/^[A-Za-z0-9.-]{1,253}$/.test(host)) throw badRequest('invalid host'); const target = `${host}:${port}`;
        const r = await new Promise((resolve) => { const s = tls.connect({ host, port, servername: host, rejectUnauthorized: false, timeout: timeoutMs }, () => { const c = s.getPeerCertificate(); const authorised = s.authorized; const authError = s.authorizationError; s.end(); resolve({ cert: c, authorised, authError }); }); s.on('error', (e) => resolve({ error: e.message })); s.on('timeout', () => { s.destroy(); resolve({ error: 'timed out' }); }); });
        if (r.error || !r.cert?.valid_to) { await store(target, null, { problems: [r.error || 'no certificate presented'] }, false); return { target, ok: false, problems: [r.error || 'no certificate presented'] }; }
        const ev = evaluate(r.cert, host, ctx.clock.now()); if (!r.authorised) ev.problems.push(`chain not trusted: ${r.authError}`); const ok = ev.problems.length === 0; await store(target, r.cert, ev, ok); if (!ok) await ctx.svc.opsAlerts?.raise('tls_certificate', target, { problems: ev.problems }).catch(() => {}); return { target, ok, subject: r.cert.subject?.CN, issuer: r.cert.issuer?.CN, ...ev };
      },
      /** The configured certificate file (PROCTOR_TLS_CERT) before it is deployed or reloaded. */
      async checkFile(file = ctx.config.tls?.certFile) { if (!file) return { ok: true, applicable: false, note: 'TLS is terminated upstream; no certificate file configured.' }; const x = new crypto.X509Certificate(fs.readFileSync(file)); const ev = evaluate({ valid_to: x.validTo, valid_from: x.validFrom, subjectaltname: x.subjectAltName }, null, ctx.clock.now()); await store(file, { subject: { CN: x.subject }, issuer: { CN: x.issuer } }, ev, !ev.problems.length); return { target: file, ok: !ev.problems.length, ...ev }; },
      async history(limit = 50) { return (await ctx.db.query('SELECT target, valid_to, days_left, ok, problems, at FROM b6_cert_checks ORDER BY at DESC LIMIT $1', [limit])).rows; },
    };
    registerHandler(ctx, { type: 'tls.check', priority: 3, timeoutMs: 30000, expectedMs: 3000, maxAttempts: 2, concurrency: 1, fn: async (payload = {}) => { const out = []; for (const h of [...(payload.hosts || []), ...(process.env.PROCTOR_TLS_WATCH || '').split(',').map((s) => s.trim()).filter(Boolean)]) { const [host, port] = h.split(':'); out.push(await api.checkHost(host, Number(port) || 443)); } if (ctx.config.tls?.certFile) out.push(await api.checkFile()); return { checked: out.length, failing: out.filter((o) => !o.ok).length }; } });
    return api;
  },
);
