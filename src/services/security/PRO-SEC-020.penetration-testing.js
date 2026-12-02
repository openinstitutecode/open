import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden, notFound } from '../../kernel/errors.js';
import { j, ms, pj, uuid } from '../../kernel/util.js';
import { PERMISSIONS } from './PRO-SEC-001.rbac.js';

const sub = (p) => p.replace(/:[A-Za-z]+/g, 'x');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

export default defineService(
  { code: 'PRO-SEC-020', key: 'pentest', name: 'Penetration Testing', status: 'blackbox',
    limitations: 'This is an automated self-test harness, not a penetration test. Tested: a static audit of the route table against the role matrix (dead or over-broad permissions, mutating public routes, self routes without a candidate guard) and an HTTP probe of every protected route with no token, a candidate token, a forged alg=none token and an oversized body. Findings are stored and tracked. NO independent human penetration test, fuzzing of media signalling, evidence-isolation attack, TURN/WebRTC testing, or infrastructure scan has been done; commission one before high-stakes use.' },
  (ctx) => ({
    staticAudit(routes) {
      const out = []; const add = (severity, area, target, detail) => out.push({ severity, area, target, detail });
      const holders = (perm) => Object.entries(PERMISSIONS).filter(([, ps]) => ps.includes(perm) || ps.includes(perm + '.assigned')).map(([r]) => r);
      for (const r of routes) {
        const id = `${r.method} ${r.path}`;
        if (r.perm) {
          const h = holders(r.perm);
          if (!h.length) add('low', 'rbac', id, `permission ${r.perm} is held by no role (dead route)`);
          if (h.includes('candidate')) add('critical', 'rbac', id, `candidates hold ${r.perm}`);
          if (h.includes('registrar') || h.includes('support')) add('info', 'rbac', id, `${r.perm} is also held by ${h.filter((x) => ['registrar', 'support'].includes(x)).join(', ')}; confirm this is intended`);
        }
        if (r.auth === 'public' && r.method !== 'GET') add('medium', 'surface', id, 'public mutating route; confirm it has its own authentication (signature or token)');
        if (r.self && !r.candidateOnly) add('medium', 'idor', id, 'self route without candidateOnly; ownership must be enforced in the handler');
        if (r.auth === 'jwt' && r.anyRole && r.method !== 'GET') add('low', 'rbac', id, 'any authenticated role may call this mutating route');
      }
      return out;
    },
    /** fetcher/baseUrl are injectable; `pause` lets a caller reset the failed-auth throttle between batches. */
    async probe({ baseUrl, routes, candidateToken, fetcher = fetch, pause = async () => {} }) {
      const out = []; const add = (severity, area, target, detail) => out.push({ severity, area, target, detail }); let n = 0, inconclusive = 0;
      const forged = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: 'attacker', role: 'admin', inst: ctx.config.institutionId, exp: 9999999999 })}.`;
      const call = async (r, headers, body) => {
        if (++n % 5 === 0) await pause();
        const res = await fetcher(baseUrl + sub(r.path), { method: r.method, headers: { ...headers, ...(!['GET', 'DELETE'].includes(r.method) ? { 'content-type': 'application/json' } : {}) }, body: ['GET', 'DELETE'].includes(r.method) ? undefined : body ?? '{}' });
        await res.text().catch(() => {});
        return res.status;
      };
      for (const r of routes.filter((x) => ['jwt', 'session'].includes(x.auth))) {
        const id = `${r.method} ${r.path}`;
        const none = await call(r, {}); if (none === 429) inconclusive++; else if (none !== 401) add('high', 'authn', id, `no credentials gave ${none}, expected 401`);
        if (r.auth === 'jwt') {
          const f = await call(r, { authorization: `Bearer ${forged}` }); if (f === 429) inconclusive++; else if (f !== 401) add('critical', 'authn', id, `forged alg=none token gave ${f}, expected 401`);
          if (r.perm && candidateToken) { const c = await call(r, { authorization: `Bearer ${candidateToken}` }); if (c === 429) inconclusive++; else if (c !== 403) add('critical', 'authz', id, `candidate token gave ${c}, expected 403`); }
        }
        if (['POST', 'PUT'].includes(r.method) && !r.binary) { const big = await call(r, {}, j({ pad: 'x'.repeat(1_200_000) })); if (![401, 413, 429].includes(big)) add('medium', 'dos', id, `oversized body gave ${big}`); }
      }
      return { probes: n, inconclusive, findings: out };
    },
    async run(principal, opts) {
      if (!ctx.svc.rbac.hasPermission(principal, 'pentest.run')) throw forbidden('pentest.run required');
      if (!Array.isArray(opts.routes) || !opts.routes.length) throw badRequest('routes required');
      const id = uuid(); await ctx.db.query('INSERT INTO pentest_runs (id, kind, run_by, started_at) VALUES ($1,$2,$3,$4)', [id, 'self_test', principal.userRef, ctx.nowIso()]);
      const stat = this.staticAudit(opts.routes); const dyn = opts.baseUrl ? await this.probe(opts) : { probes: 0, inconclusive: 0, findings: [] };
      const all = [...stat, ...dyn.findings];
      for (const f of all) await ctx.db.query("INSERT INTO pentest_findings (id, run_id, severity, area, target, detail, status, created_at) VALUES ($1,$2,$3,$4,$5,$6,'open',$7)", [uuid(), id, f.severity, f.area, f.target, f.detail, ctx.nowIso()]);
      const summary = { findings: all.length, bySeverity: all.reduce((m, f) => ((m[f.severity] = (m[f.severity] || 0) + 1), m), {}), probes: dyn.probes, inconclusive: dyn.inconclusive, routes: opts.routes.length };
      await ctx.db.query('UPDATE pentest_runs SET finished_at=$1, summary=$2 WHERE id=$3', [ctx.nowIso(), j(summary), id]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'pentest.run', targetType: 'pentest', targetId: id, details: summary });
      return { runId: id, summary, findings: all };
    },
    async findings(principal, { status = null } = {}) {
      if (!ctx.svc.rbac.hasPermission(principal, 'pentest.run')) throw forbidden('pentest.run required');
      const rows = (await ctx.db.query(`SELECT * FROM pentest_findings ${status ? 'WHERE status=$1' : ''} ORDER BY created_at DESC`, status ? [status] : [])).rows;
      return rows.map((r) => ({ id: r.id, runId: r.run_id, severity: r.severity, area: r.area, target: r.target, detail: r.detail, status: r.status, createdAt: ms(r.created_at) }));
    },
    async resolve(principal, id, { status, note }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'pentest.run')) throw forbidden('pentest.run required');
      if (!['fixed', 'accepted'].includes(status) || !note) throw badRequest('status fixed|accepted and a note are required');
      const r = await ctx.db.query('UPDATE pentest_findings SET status=$1, detail=detail || $2 WHERE id=$3', [status, ` [${status} by ${principal.userRef}: ${String(note).slice(0, 200)}]`, id]);
      if (!r.rowCount) throw notFound('finding not found');
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'pentest.resolve', targetType: 'pentest_finding', targetId: id, details: { status } });
      return { status };
    },
  }),
);
