import { defineService } from '../../kernel/define.js';
import { need, can, incidentFor, rows, one, put, count, nowIso, audit, pseudo, HOUR, DAY } from './_b8.js';
import { badRequest, forbidden, notFound, gone, tooMany } from '../../kernel/errors.js';
import { ms, iso, sha256, j } from '../../kernel/util.js';

export const LIMITS = { perDay: 10, downloads: 3, ttlMs: DAY };
const csv = (rowsArr) => { const cell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }; const cols = [...new Set(rowsArr.flatMap((r) => Object.keys(r)))]; return [cols.join(','), ...rowsArr.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n'); };
export default defineService(
  { code: 'PRO-B8-REV-011', key: 'b8RevExport', name: 'Controlled Report Export', status: 'ui_untested', limitations: 'Purpose, rate limit, expiry, download cap, pseudonymisation and the digest are tested through the API; the export page was NOT opened in a browser.' },
  (ctx) => ({
    /** A case report leaves the system only with a stated purpose, at most LIMITS.perDay per person per day, expiring after a day and downloadable LIMITS.downloads times. Identity is replaced by a pseudonym unless the exporter holds incident.manage and asks for it. */
    async create(p, { incidentId, purpose, format = 'json', identified = false }) {
      need(ctx, p, 'review.workspace'); if (!['json', 'csv'].includes(format)) throw badRequest('format must be json or csv'); const why = String(purpose || '').trim(); if (why.length < 15) throw badRequest('state the purpose (at least 15 characters)');
      if (identified && !can(ctx, p, 'incident.manage')) throw forbidden('Only case managers may export identified reports', 'identity_export_denied'); const inc = await incidentFor(ctx, p, incidentId);
      const used = await count(ctx, 'SELECT COUNT(*) AS n FROM b8_report_exports WHERE actor=$1 AND at>=$2', [p.userRef, iso(ctx.clock.now() - DAY)]); if (used >= LIMITS.perDay) throw tooMany(`Export limit of ${LIMITS.perDay} per day reached`, 3600);
      const dec = await rows(ctx, 'SELECT version,finding,consequence,rationale,created_at FROM b5_decisions WHERE incident_id=$1 ORDER BY version', [incidentId]); const hist = await ctx.svc.caseAudit.history(incidentId);
      const report = { caseNo: inc.case_no, classification: inc.classification, status: inc.status, finding: inc.finding, candidate: identified ? inc.student_ref : pseudo(ctx, inc.student_ref), exam: inc.exam_id, openedAt: inc.created_at, decisions: dec.map((d) => ({ version: Number(d.version), finding: d.finding, consequence: d.consequence, rationale: d.rationale, at: d.created_at })), history: hist.map((h) => ({ kind: h.kind, role: h.role, outcome: h.outcome, at: new Date(h.at).toISOString() })), exportedBy: p.userRef, purpose: why, exportedAt: nowIso(ctx) };
      const body = format === 'json' ? j(report) : csv([{ section: 'case', ...Object.fromEntries(Object.entries(report).filter(([, v]) => typeof v !== 'object')) }, ...report.decisions.map((d) => ({ section: 'decision', ...d })), ...report.history.map((h) => ({ section: 'history', ...h }))]);
      const digest = sha256(body); const id = await put(ctx, 'b8_report_exports', { actor: p.userRef, kind: 'case', scope_ref: incidentId, purpose: why, format, sha256: digest, bytes: Buffer.byteLength(body), body, expires_at: iso(ctx.clock.now() + LIMITS.ttlMs), downloads: 0, at: nowIso(ctx) });
      await audit(ctx, p, 'review.export.create', 'incident', incidentId, { exportId: id, format, identified, sha256: digest }); return { id, sha256: digest, bytes: Buffer.byteLength(body), expiresAt: iso(ctx.clock.now() + LIMITS.ttlMs), remainingToday: LIMITS.perDay - used - 1 };
    },
    async download(p, id) {
      need(ctx, p, 'review.workspace'); const e = await one(ctx, 'SELECT * FROM b8_report_exports WHERE id=$1', [id]); if (!e || e.actor !== p.userRef) throw notFound('No such export'); if (ms(e.expires_at) < ctx.clock.now()) throw gone('This export has expired', 'export_expired'); if (Number(e.downloads) >= LIMITS.downloads) throw forbidden('Download limit reached for this export', 'download_limit');
      await ctx.db.query('UPDATE b8_report_exports SET downloads=downloads+1 WHERE id=$1', [id]); await audit(ctx, p, 'review.export.download', 'export', id, {}); return { id, format: e.format, sha256: e.sha256, body: e.body, downloadsLeft: LIMITS.downloads - Number(e.downloads) - 1 };
    },
    async mine(p) { need(ctx, p, 'review.workspace'); return rows(ctx, 'SELECT id,scope_ref,format,sha256,bytes,expires_at,downloads,at FROM b8_report_exports WHERE actor=$1 ORDER BY at DESC LIMIT 100', [p.userRef]); },
  }),
);
