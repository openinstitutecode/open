import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows, ms, badRequest, eventWords, SEVERITIES, minutesOf } from './_g3.js';

const CATEGORIES = ['event', 'alert', 'warning', 'pause', 'interruption', 'note', 'transition'];
const BUCKET_MS = 5 * 60000;

export default defineService(
  {
    code: 'PRO-G3-DSK-213',
    key: 'g3DskTimelineQuery',
    name: 'Session Timeline Filters and Jump',
    status: 'ui_untested',
    limitations:
      'Works on the merged timeline of the session (up to its newest 500 entries). A session with more history than that reports `truncated: true`. Tested through the API with seeded events.',
  },
  (ctx) => ({
    /**
     * Filters: categories (comma list), severity (minimum), from and to (ISO times or `+N` minutes from the start), search.
     * `around` (ISO time or `+N` minutes) returns the `window` entries nearest that moment and the index of the closest one.
     */
    async query(p, sessionId, q = {}) {
      need(ctx, p, 'live.board.view');
      const s = await oneScoped(ctx, p, sessionId);
      const cats = q.categories
        ? String(q.categories)
            .split(',')
            .map((c) => c.trim())
            .filter(Boolean)
        : CATEGORIES;
      for (const c of cats)
        if (!CATEGORIES.includes(c))
          throw badRequest(`Unknown category ${c}`, { fields: ['categories'] }, 'unknown_category');
      const minSeverity = q.severity ? SEVERITIES.indexOf(q.severity) : -1;
      if (q.severity && minSeverity < 0)
        throw badRequest(`severity must be one of ${SEVERITIES.join(', ')}`, {
          fields: ['severity'],
        });

      const startMs = s.started_at ? ms(s.started_at) : null;
      const when = (v, label) => {
        if (v === undefined || v === null || v === '') return null;
        const str = String(v).trim();
        if (/^\+\d{1,5}$/.test(str)) {
          if (startMs === null)
            throw badRequest(
              'This session has not started, so minutes from the start are not available',
              { fields: [label] },
            );
          return startMs + Number(str.slice(1)) * 60000;
        }
        const t = Date.parse(str);
        if (Number.isNaN(t))
          throw badRequest(
            `${label} must be a time or +minutes from the start`,
            { fields: [label] },
            'bad_time',
          );
        return t;
      };
      const from = when(q.from, 'from');
      const to = when(q.to, 'to');
      if (from !== null && to !== null && from > to)
        throw badRequest('from must be before to', { fields: ['from'] }, 'bad_range');
      const around = when(q.around, 'around');
      const window = Math.max(3, Math.min(100, Number(q.window) || 25));
      const needle = String(q.search || '')
        .trim()
        .toLowerCase();

      const merged = await ctx.svc.b8InvTimeline.build(p, sessionId, {
        categories: cats.join(','),
        limit: 500,
      });
      // The merged timeline points at rows by reference ("event:12", "alert:<id>"). The page needs real ids to link an event or an alert.
      const eventIds = new Map(
        (
          await rows(ctx, 'SELECT seq, id FROM proctoring_events WHERE session_id=$1', [sessionId])
        ).map((e) => [String(e.seq), e.id]),
      );
      const idOf = (ref) => {
        const [kind, key] = String(ref).split(/:(.+)/);
        return kind === 'event' ? eventIds.get(key) || null : key || null;
      };
      const all = merged.items.map((i) => ({
        ...i,
        id: idOf(i.ref),
        plain: i.category === 'event' ? eventWords(i.title) : i.title,
        offsetMinutes: startMs === null ? null : Math.round((i.at - startMs) / 60000),
      }));
      let items = all.filter(
        (i) =>
          (minSeverity < 0 || SEVERITIES.indexOf(i.severity || 'info') >= minSeverity) &&
          (from === null || i.at >= from) &&
          (to === null || i.at <= to) &&
          (!needle || `${i.plain} ${i.title} ${i.category}`.toLowerCase().includes(needle)),
      );

      let nearest = null;
      if (around !== null && items.length) {
        let best = 0;
        for (let i = 1; i < items.length; i += 1)
          if (Math.abs(items[i].at - around) < Math.abs(items[best].at - around)) best = i;
        const lo = Math.max(0, best - Math.floor(window / 2));
        items = items.slice(lo, lo + window);
        nearest = best - lo;
      }

      // A strip of counts per five minutes lets the page draw where the activity was.
      const strip = [];
      if (all.length) {
        const first = all[0].at;
        const last = all[all.length - 1].at;
        const n = Math.min(120, Math.ceil((last - first + 1) / BUCKET_MS));
        for (let i = 0; i < n; i += 1)
          strip.push({
            at: new Date(first + i * BUCKET_MS).toISOString(),
            count: 0,
            worst: 'info',
          });
        for (const i of all) {
          const b = strip[Math.min(n - 1, Math.floor((i.at - first) / BUCKET_MS))];
          b.count += 1;
          if (SEVERITIES.indexOf(i.severity || 'info') > SEVERITIES.indexOf(b.worst))
            b.worst = i.severity;
        }
      }
      return {
        sessionId,
        startedAt: s.started_at,
        total: all.length,
        shown: items.length,
        truncated: merged.total > all.length,
        nearestIndex: nearest,
        categories: Object.fromEntries(
          CATEGORIES.map((c) => [c, all.filter((i) => i.category === c).length]),
        ),
        strip,
        spanMinutes: all.length ? minutesOf(all[all.length - 1].at - all[0].at) : 0,
        items,
      };
    },
  }),
);
