import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { badRequest, notFound } from '../../kernel/errors.js';
import { need, rows, one, nowIso, projectRoot } from './_util.js';
import { ms } from '../../kernel/util.js';

export const REVIEW_DAYS = 180;

/** Splits a markdown runbook file into runbooks: each "## heading" becomes one, its numbered or bulleted lines become steps. */
export function parseRunbooks(md) {
  const out = []; let cur = null; for (const line of String(md).split('\n')) { const h = /^##\s+(.+)$/.exec(line); if (h) { cur = { title: h[1].trim(), steps: [] }; out.push(cur); continue; } const s = /^\s*(?:\d+[.)]|[-*])\s+(.+)$/.exec(line); if (s && cur) cur.steps.push(s[1].trim()); } return out.filter((r) => r.steps.length);
}

export default defineService(
  { code: 'PRO-B7-OBS-021', key: 'b7Runbooks', name: 'Operational Runbook Registry', status: 'built' },
  (ctx) => ({
    async upsert(principal, { code, title, triggerKind = null, steps, owner = null, source = 'manual' }) {
      need(ctx, principal, 'ops.manage'); if (!/^[A-Z0-9-]{3,40}$/.test(String(code))) throw badRequest('code must be 3-40 characters of A-Z, 0-9 and -'); if (!title || !Array.isArray(steps) || !steps.length || steps.some((s) => typeof s !== 'string' || !s.trim())) throw badRequest('title and a non-empty list of step strings are required');
      await ctx.db.query('INSERT INTO b7_runbooks (code,title,trigger_kind,steps,owner,source,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (code) DO UPDATE SET title=$2, trigger_kind=$3, steps=$4, owner=COALESCE($5, b7_runbooks.owner), source=$6, updated_at=$7', [code, String(title).slice(0, 200), triggerKind, JSON.stringify(steps.map((s) => s.trim().slice(0, 500))), owner, source, nowIso(ctx)]); return this.get(code);
    },
    /** Loads runbooks from a markdown file in the repository (default: the Batch 5 operations runbook). Existing owners and review dates are kept. */
    async importMarkdown(principal, file = path.join(projectRoot(), 'BATCH5_OPERATIONS_RUNBOOK.md')) { need(ctx, principal, 'ops.manage'); const rbs = parseRunbooks(fs.readFileSync(file, 'utf8')); let n = 0; for (const r of rbs) { const code = `RB-${r.title.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30)}`; if (code.length < 6) continue; await this.upsert(principal, { code, title: r.title, steps: r.steps, source: path.basename(file) }); n++; } return { imported: n }; },
    async get(code) { const r = await one(ctx, 'SELECT * FROM b7_runbooks WHERE code=$1', [code]); if (!r) throw notFound('No such runbook'); return { ...r, steps: JSON.parse(r.steps) }; },
    async list() { return (await rows(ctx, 'SELECT code,title,trigger_kind,owner,last_reviewed_at,last_drilled_at FROM b7_runbooks ORDER BY code')); },
    async forAlert(kind) { return (await rows(ctx, 'SELECT code,title,steps FROM b7_runbooks WHERE trigger_kind=$1', [kind])).map((r) => ({ ...r, steps: JSON.parse(r.steps) })); },
    async markReviewed(principal, code, { drilled = false } = {}) { need(ctx, principal, 'ops.manage'); await this.get(code); await ctx.db.query(`UPDATE b7_runbooks SET last_reviewed_at=$1 ${drilled ? ', last_drilled_at=$1' : ''} WHERE code=$2`, [nowIso(ctx), code]); return this.get(code); },
    /** Runbooks nobody owns, never reviewed or not reviewed within six months, and alert kinds that have a runbook trigger vs those that do not. */
    async gaps() { const all = await this.list(); const stale = all.filter((r) => !r.last_reviewed_at || ctx.clock.now() - ms(r.last_reviewed_at) > REVIEW_DAYS * 86400000).map((r) => r.code); const kinds = (await rows(ctx, 'SELECT DISTINCT kind FROM ops_alerts')).map((r) => r.kind); const covered = new Set(all.map((r) => r.trigger_kind).filter(Boolean)); return { total: all.length, unowned: all.filter((r) => !r.owner).map((r) => r.code), notReviewedRecently: stale, alertKindsWithoutRunbook: kinds.filter((k) => !covered.has(k)) }; },
  }),
);
