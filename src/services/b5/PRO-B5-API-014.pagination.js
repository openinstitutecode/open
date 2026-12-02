import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-B5-API-014', key: 'b5Pagination', name: 'Pagination Enforcement', status: 'built' },
  () => ({
    /** Strict: a limit above the maximum is rejected (not silently clamped) so callers never believe they received everything. */
    parse(query, { defaultLimit = 50, maxLimit = 200 } = {}) {
      const num = (k, d, lo, hi) => { if (query[k] === undefined || query[k] === '') return d; if (!/^\d{1,9}$/.test(query[k])) throw badRequest(`${k} must be a non-negative integer`, undefined, 'invalid_pagination'); const n = Number(query[k]); if (n < lo || n > hi) throw badRequest(`${k} must be between ${lo} and ${hi}`, undefined, 'invalid_pagination'); return n; };
      return { limit: num('limit', defaultLimit, 1, maxLimit), offset: num('offset', 0, 0, 10000000) };
    },
    /** Pass rows fetched with LIMIT limit+1; returns the standard page envelope. */
    envelope(rows, { limit, offset }) { return { items: rows.slice(0, limit), page: { limit, offset, hasMore: rows.length > limit } }; },
  }),
);
