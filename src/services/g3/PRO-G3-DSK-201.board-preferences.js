import { defineService } from '../../kernel/define.js';
import { need, ownerOf, prefsRow, savePrefs, oneOfList, flag, one, badRequest } from './_g3.js';

export const DENSITIES = ['compact', 'comfortable', 'large'];
export const SORT_KEYS = ['priority', 'time_left', 'candidate'];

export default defineService(
  {
    code: 'PRO-G3-DSK-201',
    key: 'g3DskBoardPrefs',
    name: 'Board Preferences',
    status: 'ui_untested',
    limitations:
      'Saved per person on the server so a choice follows them between desks. Tested through the API; the way a density looks on a real wall display was not judged.',
  },
  (ctx) => {
    const shape = (r) => ({
      density: r.density,
      sound: !!Number(r.sound),
      flash: !!Number(r.flash),
      sort: { key: r.sort_key, dir: r.sort_dir },
      defaultView: r.default_view,
      updatedAt: r.updated_at,
      options: { densities: DENSITIES, sortKeys: SORT_KEYS },
    });
    return {
      async get(p) {
        need(ctx, p, 'live.board.view');
        return shape(await prefsRow(ctx, ownerOf(p)));
      },

      /** Saves only the fields that were sent. An unknown value is refused with the list of allowed ones. */
      async save(p, body = {}) {
        need(ctx, p, 'live.board.view');
        const patch = {};
        if (body.density !== undefined)
          patch.density = oneOfList(body.density, DENSITIES, 'density');
        if (body.sound !== undefined) patch.sound = flag(body.sound);
        if (body.flash !== undefined) patch.flash = flag(body.flash);
        if (body.sort !== undefined) {
          const key = oneOfList(body.sort?.key, SORT_KEYS, 'sort.key');
          const dir = oneOfList(body.sort?.dir || 'asc', ['asc', 'desc'], 'sort.dir');
          patch.sort_key = key;
          patch.sort_dir = dir;
        }
        if (body.defaultView !== undefined) {
          if (body.defaultView === null) patch.default_view = null;
          else {
            const v = await one(ctx, 'SELECT id FROM g3_saved_views WHERE id=$1 AND owner=$2', [
              body.defaultView,
              ownerOf(p),
            ]);
            if (!v)
              throw badRequest(
                'That saved view is not yours',
                { fields: ['defaultView'] },
                'view_not_yours',
              );
            patch.default_view = v.id;
          }
        }
        if (!Object.keys(patch).length) throw badRequest('Nothing to save', null, 'empty_patch');
        return shape(await savePrefs(ctx, ownerOf(p), patch));
      },

      async reset(p) {
        need(ctx, p, 'live.board.view');
        await ctx.db.query('DELETE FROM g3_desk_prefs WHERE owner=$1', [ownerOf(p)]);
        return shape(await prefsRow(ctx, ownerOf(p)));
      },
    };
  },
);
