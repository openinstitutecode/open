import { defineService } from '../../kernel/define.js';
import {
  need,
  ownerOf,
  rows,
  boardTiles,
  bucket,
  BAND_RANK,
  badRequest,
  pageOf,
  paged,
  oneOfList,
} from './_g3.js';

const STATES = ['waiting', 'admitted', 'active', 'paused', 'locked', 'disconnected'];
const BANDS = ['critical', 'attention', 'normal'];
const CONNECTIONS = ['ok', 'trouble', 'lost'];
const SORTS = ['priority', 'time_left', 'candidate'];

/** One word for the connection of a tile: ok, trouble (some stream lost) or lost (the device went quiet). */
export function connectionOf(t) {
  if (t.connection?.tone === 'bad' || (t.heartbeatAgeMs !== null && t.heartbeatAgeMs > 90000))
    return 'lost';
  if ((t.streams?.lost || []).length) return 'trouble';
  return 'ok';
}

/** Why a tile is where it is, in words. */
export function whyWords(t) {
  const out = [];
  const a = t.alerts || {};
  if (a.critical) out.push(`${a.critical} critical alert${a.critical === 1 ? '' : 's'}`);
  if (a.high) out.push(`${a.high} high alert${a.high === 1 ? '' : 's'}`);
  const rest = (a.medium || 0) + (a.low || 0);
  if (rest) out.push(`${rest} other alert${rest === 1 ? '' : 's'}`);
  if (t.pendingPause) out.push('asked to pause');
  const c = connectionOf(t);
  if (c === 'lost') out.push('connection lost');
  else if (c === 'trouble')
    out.push(`${t.streams.lost.map((s) => s.replace(/_/g, ' ')).join(' and ')} feed lost`);
  return out;
}

export default defineService(
  {
    code: 'PRO-G3-DSK-202',
    key: 'g3DskBoardQuery',
    name: 'Board Filters and Sorting',
    status: 'ui_untested',
    limitations:
      'Filtering and sorting happen on the server over the tiles this person may see. Covers FE-DSK-202 (filters) and FE-DSK-203 (sorting). Tested through the API with seeded sessions.',
  },
  (ctx) => ({
    /**
     * q: examId, band (comma list), state (comma list), connection (comma list), search, sort, dir, limit, offset.
     * A value the server does not know is refused rather than ignored, so a stale saved view cannot hide sessions silently.
     */
    async query(p, q = {}) {
      need(ctx, p, 'live.board.view');
      const list = (v, allowed, label) => {
        if (v === undefined || v === null || v === '') return null;
        const parts = String(v)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        for (const x of parts) oneOfList(x, allowed, label);
        return parts;
      };
      const bands = list(q.band, BANDS, 'band');
      const states = list(q.state, STATES, 'state');
      const conns = list(q.connection, CONNECTIONS, 'connection');
      const sort = oneOfList(q.sort || 'priority', SORTS, 'sort');
      const dir = oneOfList(q.dir || 'asc', ['asc', 'desc'], 'dir');
      const needle = String(q.search || '')
        .trim()
        .toLowerCase();
      if (needle.length > 60)
        throw badRequest('search can be at most 60 characters', { fields: ['search'] });

      const pins = new Map(
        (await rows(ctx, 'SELECT session_id, note FROM g3_pins WHERE owner=$1', [ownerOf(p)])).map(
          (r) => [r.session_id, r.note],
        ),
      );
      const all = (await boardTiles(ctx, p, null)).map((t) => ({
        ...t,
        connectionClass: connectionOf(t),
        why: whyWords(t),
        pinned: pins.has(t.sessionId),
        pinNote: pins.get(t.sessionId) || null,
      }));
      const pinnedOnly = q.pinned === '1' || q.pinned === true;
      const pinnedFirst = !(q.pinnedFirst === '0' || q.pinnedFirst === false);
      const matches = all.filter(
        (t) =>
          (!q.examId || t.examId === q.examId) &&
          (!bands || bands.includes(t.band)) &&
          (!states || states.includes(t.state)) &&
          (!conns || conns.includes(t.connectionClass)) &&
          (!needle || t.studentRef.toLowerCase().includes(needle)) &&
          (!pinnedOnly || t.pinned),
      );

      const sign = dir === 'desc' ? -1 : 1;
      const byRef = (a, b) => a.studentRef.localeCompare(b.studentRef);
      const compare = {
        priority: (a, b) =>
          BAND_RANK[a.band] - BAND_RANK[b.band] || b.score - a.score || byRef(a, b),
        time_left: (a, b) => {
          const x = a.remainingMs ?? Number.POSITIVE_INFINITY;
          const y = b.remainingMs ?? Number.POSITIVE_INFINITY;
          return x - y || byRef(a, b);
        },
        candidate: byRef,
      }[sort];
      matches.sort(
        (a, b) => (pinnedFirst ? Number(b.pinned) - Number(a.pinned) : 0) || sign * compare(a, b),
      );

      const facets = {
        exams: Object.entries(bucket(all, (t) => t.examId)).map(([id, v]) => ({
          id,
          count: v.length,
        })),
        bands: BANDS.map((b) => ({ id: b, count: all.filter((t) => t.band === b).length })),
        states: STATES.map((s) => ({
          id: s,
          count: all.filter((t) => t.state === s).length,
        })).filter((x) => x.count),
        connections: CONNECTIONS.map((c) => ({
          id: c,
          count: all.filter((t) => t.connectionClass === c).length,
        })),
        pinned: all.filter((t) => t.pinned).length,
      };
      const pg = paged(matches, pageOf(q, { def: 200, max: 500 }));
      return {
        ...pg,
        facets,
        applied: {
          pinned: pinnedOnly,
          examId: q.examId || null,
          band: bands,
          state: states,
          connection: conns,
          search: needle || null,
          sort,
          dir,
        },
        total: all.length,
        hiddenByFilters: all.length - matches.length,
      };
    },
  }),
);
