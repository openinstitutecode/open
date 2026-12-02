import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';
import { hmacHex } from '../../kernel/util.js';
import { buildPdf } from './_pdf.js';

const REPORTS = { sessions: 'sessionAnalytics', alerts: 'alertAnalytics', workload: 'workloadReports', storage: 'storageAnalytics', connectivity: 'connectivityAnalytics', sla: 'slaMonitoring' };
const csvCell = (v) => { let s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export default defineService(
  { code: 'PRO-ADM-010', key: 'reportExport', name: 'Exportable Reports', status: 'built' },
  (ctx) => ({
    pseudonym(ref) { return 'p_' + hmacHex(ctx.config.tokenSecret, 'pseudo|' + ref).slice(0, 12); },
    /** Flattens a report into CSV rows. Person identifiers (invigilator, student) are replaced by a stable keyed pseudonym unless `identified` is set, which needs report.export. */
    async table(principal, name, params = {}, { identified = false } = {}) {
      const svcKey = REPORTS[name]; if (!svcKey) throw badRequest(`report must be one of ${Object.keys(REPORTS).join(', ')}`);
      if (!ctx.svc.rbac.hasPermission(principal, 'report.export') && !ctx.svc.rbac.hasPermission(principal, 'report.view')) throw forbidden('report.view required');
      if (identified && !ctx.svc.rbac.hasPermission(principal, 'report.export')) throw forbidden('report.export required for identified exports');
      const data = await ctx.svc[svcKey].report(principal, params);
      let rows = Array.isArray(data) ? data : Object.entries(data).map(([k, v]) => ({ metric: k, value: v }));
      rows = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, !identified && ['invigilator', 'studentRef', 'actor'].includes(k) ? this.pseudonym(v) : v])));
      const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
      return { rows, cols };
    },
    async csv(principal, name, params = {}, opts = {}) {
      const { rows, cols } = await this.table(principal, name, params, opts);
      const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n');
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'report.export', targetType: 'report', targetId: name, details: { identified: !!opts.identified, rows: rows.length, format: 'csv' } });
      return { filename: `${name}-${new Date(ctx.clock.now()).toISOString().slice(0, 10)}.csv`, csv };
    },
    /** PDF with the same pseudonymisation and the same audit trail; cells are truncated to keep columns readable. */
    async pdf(principal, name, params = {}, opts = {}) {
      const { rows, cols } = await this.table(principal, name, params, opts);
      const cut = (v) => { const t = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return t.length > 28 ? t.slice(0, 27) + '~' : t; };
      const lines = [`Generated ${new Date(ctx.clock.now()).toISOString()} - ${opts.identified ? 'IDENTIFIED' : 'pseudonymised'} - ${rows.length} rows`, '', ...rows.flatMap((r, i) => [`#${i + 1}`, ...cols.filter((c) => r[c] !== undefined).map((c) => `  ${c}: ${cut(r[c])}`)])];
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'report.export', targetType: 'report', targetId: name, details: { identified: !!opts.identified, rows: rows.length, format: 'pdf' } });
      return { filename: `${name}-${new Date(ctx.clock.now()).toISOString().slice(0, 10)}.pdf`, pdf: buildPdf({ title: `MEASUR Proctoring report: ${name}`, lines, footer: 'Confidential - handle under the privacy notice' }) };
    },
  }),
);
