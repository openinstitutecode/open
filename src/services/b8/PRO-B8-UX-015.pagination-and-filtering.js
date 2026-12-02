import { defineService } from '../../kernel/define.js';
import { rows, one, put, nowIso, pageOf } from './_b8.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { j, pj } from '../../kernel/util.js';

/** Allowed filters and sorts per list; anything else is refused so a typo never silently returns everything. */
export const VIEWS = {
  review_queue: { filters: { status: ['open', 'assigned', 'under_review', 'awaiting_candidate', 'escalated', 'appealed'], classification: ['technical', 'integrity_concern'], mine: ['true', 'false'] }, sorts: ['due', 'status'] },
  alert_queue: { filters: { severity: ['info', 'low', 'medium', 'high', 'critical'], status: ['open', 'acknowledged', 'dismissed', 'irrelevant', 'inconclusive', 'investigate'], kind: ['technical', 'ai_indicator', 'review'] }, sorts: ['severity', 'age'] },
  sessions: { filters: { state: ['waiting', 'admitted', 'active', 'paused', 'locked', 'disconnected', 'submitted', 'closed', 'abandoned', 'terminated'], examId: 'text' }, sorts: ['attention', 'state', 'student'] },
  jobs: { filters: { status: ['queued', 'running', 'succeeded', 'failed', 'dead', 'cancelled', 'blocked'], type: 'text' }, sorts: ['age'] },
  notifications: { filters: { status: ['queued', 'sending', 'sent', 'delivered', 'failed', 'suppressed', 'dead'], channel: 'text' }, sorts: ['age'] },
};
export default defineService(
  { code: 'PRO-B8-UX-015', key: 'b8UxFilters', name: 'Pagination and Filtering (with saved filters)', status: 'ui_untested', limitations: 'Query normalisation, strict paging and saved filters are tested through the API; the filter bar was not seen in a browser.' },
  (ctx) => ({
    views() { return VIEWS; },
    /** Validates a query for a list and returns {filters, sort, page}. */
    normalize(view, q = {}) {
      const v = VIEWS[view]; if (!v) throw badRequest(`unknown list ${view}`); const filters = {}; const allowed = Object.keys(v.filters);
      for (const [k, val] of Object.entries(q)) { if (['limit', 'offset', 'sort', 'dir'].includes(k)) continue; if (!allowed.includes(k)) throw badRequest(`filter "${k}" is not available for ${view}`, { allowed }, 'unknown_filter'); const rule = v.filters[k]; if (rule === 'text') { if (!/^[\w .:@/-]{1,80}$/.test(String(val))) throw badRequest(`filter "${k}" has an invalid value`, null, 'invalid_filter'); } else if (!rule.includes(String(val))) throw badRequest(`filter "${k}" must be one of ${rule.join(', ')}`, null, 'invalid_filter'); filters[k] = String(val); }
      const sort = q.sort === undefined ? v.sorts[0] : q.sort; if (!v.sorts.includes(sort)) throw badRequest(`sort must be one of ${v.sorts.join(', ')}`, null, 'invalid_sort'); const dir = q.dir === undefined ? 'asc' : q.dir; if (!['asc', 'desc'].includes(dir)) throw badRequest('dir must be asc or desc'); return { view, filters, sort, dir, page: pageOf(q) };
    },
    async save(p, view, name, filter) { const n = this.normalize(view, filter || {}); const nm = String(name || '').trim(); if (!/^[\w .-]{2,40}$/.test(nm)) throw badRequest('name must be 2-40 characters'); if ((await rows(ctx, 'SELECT id FROM b8_saved_filters WHERE owner=$1', [p.userRef])).length >= 30) throw conflict('You can keep up to 30 saved filters', 'too_many_filters'); try { const id = await put(ctx, 'b8_saved_filters', { owner: p.userRef, view, name: nm, filter: { filters: n.filters, sort: n.sort, dir: n.dir }, created_at: nowIso(ctx) }); return { id, name: nm, ...n }; } catch (e) { if (/unique|constraint/i.test(String(e.message))) throw conflict('You already have a filter with that name', 'filter_exists'); throw e; } },
    async list(p, view) { return (await rows(ctx, `SELECT id,view,name,filter FROM b8_saved_filters WHERE owner=$1${view ? ' AND view=$2' : ''} ORDER BY name`, view ? [p.userRef, view] : [p.userRef])).map((r) => ({ id: r.id, view: r.view, name: r.name, ...pj(r.filter) })); },
    async remove(p, id) { const r = await ctx.db.query('DELETE FROM b8_saved_filters WHERE id=$1 AND owner=$2', [id, p.userRef]); return { removed: r.rowCount ?? r.changes ?? 0 }; },
  }),
);
