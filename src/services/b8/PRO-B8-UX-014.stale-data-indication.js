import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { iso } from '../../kernel/util.js';

/** How old each kind of view may get before a person should be told. */
export const MAX_AGE_MS = { live_board: 15000, alert_queue: 30000, review_queue: 120000, dashboards: 300000, reports: 900000, config: 3600000 };
const label = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`; };
export default defineService(
  { code: 'PRO-B8-UX-014', key: 'b8UxStale', name: 'Stale-Data Indication', status: 'ui_untested', limitations: 'Freshness classification and the stamped envelope are tested through the API; the "last updated" banner was not seen in a browser.' },
  (ctx) => ({
    policies() { return { ...MAX_AGE_MS }; },
    /** fresh (within the limit), aging (up to 3x), stale (beyond). A live view that is stale must say so, because an unchanged screen looks like an unchanged world. */
    evaluate(view, fetchedAtMs, now = ctx.clock.now()) { const max = MAX_AGE_MS[view]; if (!max) throw badRequest(`unknown view ${view}`); const age = Math.max(0, now - Number(fetchedAtMs)); const state = age <= max ? 'fresh' : age <= 3 * max ? 'aging' : 'stale'; return { view, state, ageMs: age, ageLabel: label(age), maxAgeMs: max, banner: state === 'fresh' ? null : state === 'aging' ? `Updated ${label(age)}. Refreshing…` : `This view has not updated since ${label(age)}. Do not rely on it; refresh or check your connection.`, politeness: state === 'stale' ? 'assertive' : 'polite' }; },
    /** Wraps a payload with the time it was produced so the page can compute its own age. */
    stamp(view, data) { if (!MAX_AGE_MS[view]) throw badRequest(`unknown view ${view}`); return { data, meta: { view, fetchedAt: iso(ctx.clock.now()), fetchedAtMs: ctx.clock.now(), maxAgeMs: MAX_AGE_MS[view] } }; },
  }),
);
