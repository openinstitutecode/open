import { defineService } from '../../kernel/define.js';
import {
  need,
  ownerOf,
  prefsRow,
  savePrefs,
  oneOfList,
  int,
  badRequest,
  scopedSessions,
} from './_g3.js';

const TIERS = ['high', 'medium', 'low', 'still'];
const KBPS = { high: 600, medium: 250, low: 90, still: 12 };

export default defineService(
  {
    code: 'PRO-G3-DSK-249',
    key: 'g3DskWallQuality',
    name: 'Wall Bandwidth Guard and Per-Tile Quality',
    status: 'blackbox',
    limitations:
      'The plan (who is shown, at what quality, inside the connection budget) is computed and tested on the server. The real video quality and the measured connection speed come from the browser and were NOT checked with a live wall.',
  },
  (ctx) => ({
    tiers: () => TIERS.map((t) => ({ tier: t, kbps: KBPS[t] })),

    /** The wall plan with this person's per-tile overrides applied, and the budget that was actually used. */
    async plan(p, { examId = null, downlinkKbps = 4000, maxTiles = 16 } = {}) {
      need(ctx, p, 'live.board.view');
      const budget = int(Math.round(Number(downlinkKbps)), 'downlinkKbps', {
        min: 50,
        max: 1000000,
      });
      const base = await ctx.svc.b8InvWall.plan(p, { examId, downlinkKbps: budget, maxTiles });
      const prefs = await prefsRow(ctx, ownerOf(p));
      const wanted = prefs.wall_quality || {};
      let used = base.usedKbps;
      const tiles = base.tiles.map((t) => {
        const want = wanted[t.sessionId];
        if (!want || want === t.quality) return { ...t, overridden: false };
        const delta = KBPS[want] - t.kbps;
        // A person may lower quality freely; raising it is allowed only while the budget has room.
        if (delta > 0 && used + delta > budget)
          return {
            ...t,
            overridden: false,
            refused: `Not enough connection left for ${want} quality`,
          };
        used += delta;
        return { ...t, quality: want, kbps: KBPS[want], overridden: true };
      });
      return {
        ...base,
        tiles,
        usedKbps: used,
        headroomKbps: Math.max(0, budget - used),
        overBudget: used > budget,
        guard: used > 0.9 * budget ? 'tight' : 'ok',
        suggestion:
          used > 0.9 * budget
            ? 'The connection is nearly full. Lower a few tiles to "still" to keep the wall smooth.'
            : null,
      };
    },

    async setTile(p, sessionId, quality) {
      need(ctx, p, 'live.board.view');
      const [s] = await scopedSessions(ctx, p, { sessionId });
      if (!s)
        throw badRequest(
          'No such session in your scope',
          { fields: ['sessionId'] },
          'not_in_scope',
        );
      const prefs = await prefsRow(ctx, ownerOf(p));
      const next = { ...(prefs.wall_quality || {}) };
      if (quality === null) delete next[sessionId];
      else next[sessionId] = oneOfList(quality, TIERS, 'quality');
      await savePrefs(ctx, ownerOf(p), { wall_quality: next });
      return { sessionId, quality: next[sessionId] || null, overrides: Object.keys(next).length };
    },

    async clearAll(p) {
      need(ctx, p, 'live.board.view');
      await savePrefs(ctx, ownerOf(p), { wall_quality: {} });
      return { cleared: true };
    },
  }),
);
