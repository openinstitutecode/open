import { defineService } from '../../kernel/define.js';
import {
  need,
  ownerOf,
  rows,
  one,
  put,
  nowIso,
  text,
  asJson,
  badRequest,
  conflict,
  notFound,
  oneOfList,
  flag,
} from './_g3.js';

const MAX_VIEWS = 12;
const KEYS = ['examId', 'band', 'state', 'connection', 'search', 'sort', 'dir', 'density'];

/** Keeps only the keys a board view understands, as short strings. Anything else is dropped so a view never carries surprises. */
export function cleanConfig(config) {
  const out = {};
  for (const k of KEYS) {
    const v = config?.[k];
    if (v === undefined || v === null || v === '') continue;
    const s = Array.isArray(v) ? v.join(',') : String(v);
    if (s.length > 120) throw badRequest(`${k} is too long for a saved view`, { fields: [k] });
    out[k] = s;
  }
  if (out.density) oneOfList(out.density, ['compact', 'comfortable', 'large'], 'density');
  if (out.sort) oneOfList(out.sort, ['priority', 'time_left', 'candidate'], 'sort');
  return out;
}

export default defineService(
  {
    code: 'PRO-G3-DSK-205',
    key: 'g3DskSavedViews',
    name: 'Saved Board Views',
    status: 'ui_untested',
    limitations:
      'Views are private to the person who made them. Tested through the API; the picker was not used on a touch screen.',
  },
  (ctx) => {
    const shape = (r) => ({
      id: r.id,
      name: r.name,
      config: asJson(r.config, {}),
      isDefault: !!Number(r.is_default),
      updatedAt: r.updated_at,
    });
    const mine = async (p, id) => {
      const r = await one(ctx, 'SELECT * FROM g3_saved_views WHERE id=$1 AND owner=$2', [
        id,
        ownerOf(p),
      ]);
      if (!r) throw notFound('No such saved view');
      return r;
    };
    return {
      async list(p) {
        need(ctx, p, 'live.board.view');
        const list = await rows(ctx, 'SELECT * FROM g3_saved_views WHERE owner=$1 ORDER BY name', [
          ownerOf(p),
        ]);
        return { items: list.map(shape), limit: MAX_VIEWS };
      },

      async create(p, { name, config, makeDefault = false } = {}) {
        need(ctx, p, 'live.board.view');
        const title = text(name, 'name', { min: 2, max: 40 });
        const clean = cleanConfig(config);
        if (!Object.keys(clean).length)
          throw badRequest(
            'Set at least one filter or sort before saving a view',
            { fields: ['config'] },
            'empty_view',
          );
        const have = await rows(ctx, 'SELECT name FROM g3_saved_views WHERE owner=$1', [
          ownerOf(p),
        ]);
        if (have.length >= MAX_VIEWS)
          throw conflict(`You can keep ${MAX_VIEWS} saved views. Delete one first.`, 'view_limit');
        if (have.some((v) => v.name.toLowerCase() === title.toLowerCase()))
          throw conflict('You already have a view with that name.', 'view_name_taken');
        const now = nowIso(ctx);
        const id = await put(ctx, 'g3_saved_views', {
          owner: ownerOf(p),
          name: title,
          config: clean,
          is_default: 0,
          created_at: now,
          updated_at: now,
        });
        if (makeDefault) await this.setDefault(p, id);
        return shape(await mine(p, id));
      },

      async rename(p, id, { name }) {
        need(ctx, p, 'live.board.view');
        await mine(p, id);
        const title = text(name, 'name', { min: 2, max: 40 });
        const clash = await one(
          ctx,
          'SELECT id FROM g3_saved_views WHERE owner=$1 AND LOWER(name)=LOWER($2) AND id<>$3',
          [ownerOf(p), title, id],
        );
        if (clash) throw conflict('You already have a view with that name.', 'view_name_taken');
        await ctx.db.query('UPDATE g3_saved_views SET name=$1, updated_at=$2 WHERE id=$3', [
          title,
          nowIso(ctx),
          id,
        ]);
        return shape(await mine(p, id));
      },

      async update(p, id, { config }) {
        need(ctx, p, 'live.board.view');
        await mine(p, id);
        const clean = cleanConfig(config);
        if (!Object.keys(clean).length)
          throw badRequest(
            'A view needs at least one setting',
            { fields: ['config'] },
            'empty_view',
          );
        await ctx.db.query('UPDATE g3_saved_views SET config=$1, updated_at=$2 WHERE id=$3', [
          JSON.stringify(clean),
          nowIso(ctx),
          id,
        ]);
        return shape(await mine(p, id));
      },

      /** Exactly one default per person; the board opens with it. */
      async setDefault(p, id) {
        need(ctx, p, 'live.board.view');
        await mine(p, id);
        await ctx.db.query('UPDATE g3_saved_views SET is_default=0 WHERE owner=$1', [ownerOf(p)]);
        await ctx.db.query('UPDATE g3_saved_views SET is_default=$1 WHERE id=$2', [flag(true), id]);
        await ctx.db.query(
          `INSERT INTO g3_desk_prefs (owner, updated_at) VALUES ($1,$2)
           ON CONFLICT (owner) DO UPDATE SET default_view=$3, updated_at=$2`,
          [ownerOf(p), nowIso(ctx), id],
        );
        return shape(await mine(p, id));
      },

      async clearDefault(p) {
        need(ctx, p, 'live.board.view');
        await ctx.db.query('UPDATE g3_saved_views SET is_default=0 WHERE owner=$1', [ownerOf(p)]);
        await ctx.db.query(
          'UPDATE g3_desk_prefs SET default_view=NULL, updated_at=$1 WHERE owner=$2',
          [nowIso(ctx), ownerOf(p)],
        );
        return { cleared: true };
      },

      async remove(p, id) {
        need(ctx, p, 'live.board.view');
        await mine(p, id);
        await ctx.db.query('DELETE FROM g3_saved_views WHERE id=$1', [id]);
        await ctx.db.query(
          'UPDATE g3_desk_prefs SET default_view=NULL WHERE owner=$1 AND default_view=$2',
          [ownerOf(p), id],
        );
        return { removed: true };
      },
    };
  },
);
