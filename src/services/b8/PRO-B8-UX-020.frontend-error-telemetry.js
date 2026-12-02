import { defineService } from '../../kernel/define.js';
import { rows, one, nowIso, hex, need, DAY } from './_b8.js';
import { badRequest } from '../../kernel/errors.js';
import { sha256, iso } from '../../kernel/util.js';

/** Removes what must never reach a log: bearer tokens, JWTs, e-mail addresses, long digit strings, and the query string and fragment of every URL. */
export function scrub(text) { return String(text ?? '').replace(/eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{4,}/g, '[jwt]').replace(/\b(Bearer|token|secret|key|code|state)[=:\s]+[\w.~+/-]{8,}/gi, '$1=[redacted]').replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]').replace(/\b\d{9,}\b/g, '[number]').replace(/(https?:\/\/[^\s?#"')]+)[?#][^\s"')]*/g, '$1').slice(0, 2000); }
export const normalise = (m) => scrub(m).replace(/\b[0-9a-f]{8,}\b/gi, '#').replace(/\d+/g, 'N');
export default defineService(
  { code: 'PRO-B8-UX-020', key: 'b8UxTelemetry', name: 'Frontend Error Telemetry', status: 'ui_untested', limitations: 'Scrubbing, grouping and counting are tested through the API with synthetic reports; the browser reporter (public/app/ui8.js) was not run, so real error shapes from real browsers are untested.' },
  (ctx) => ({
    /** Accepts one browser error report. Grouped by a fingerprint of the normalised message and top stack frame, so a thousand identical failures are one row with a count. */
    async ingest(report, { userAgent = '' } = {}) {
      if (!report || typeof report !== 'object') throw badRequest('report required'); const message = scrub(report.message).trim(); if (!message) throw badRequest('message required'); const page = String(report.page || '').replace(/[?#].*$/, '').slice(0, 120); if (!/^\/[\w./-]*$/.test(page)) throw badRequest('page must be a path'); const stack = scrub(report.stack).split('\n').slice(0, 8).join('\n'); const top = (stack.split('\n')[1] || stack.split('\n')[0] || '').replace(/:\d+:\d+/g, '').trim();
      const fp = sha256(`${page}|${normalise(message)}|${top}`).slice(0, 32); const now = nowIso(ctx); const ex = await one(ctx, 'SELECT id,count FROM b8_ui_errors WHERE fingerprint=$1', [fp]);
      if (ex) { await ctx.db.query('UPDATE b8_ui_errors SET count=count+1, last_at=$1 WHERE fingerprint=$2', [now, fp]); return { fingerprint: fp, count: Number(ex.count) + 1, new: false }; }
      await ctx.db.query('INSERT INTO b8_ui_errors (id,fingerprint,page,message,stack,user_agent,release,count,first_at,last_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [hex(12), fp, page, message.slice(0, 500), stack, String(userAgent).slice(0, 160), String(report.release || '').slice(0, 40), 1, now, now]); return { fingerprint: fp, count: 1, new: true };
    },
    async top(p, { sinceHours = 24, limit = 20 } = {}) { need(ctx, p, 'admin.console', 'ops.manage'); return rows(ctx, 'SELECT fingerprint,page,message,count,first_at,last_at,release FROM b8_ui_errors WHERE last_at>=$1 ORDER BY count DESC, last_at DESC LIMIT $2', [iso(ctx.clock.now() - Math.min(720, Math.max(1, Number(sinceHours) || 24)) * 3600000), Math.min(100, Math.max(1, Number(limit) || 20))]); },
    async prune(days = 30) { const r = await ctx.db.query('DELETE FROM b8_ui_errors WHERE last_at < $1', [iso(ctx.clock.now() - days * DAY)]); return { removed: r.rowCount ?? r.changes ?? 0 }; },
  }),
);
