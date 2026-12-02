import { defineService } from '../../kernel/define.js';
import { one, nowIso, hex, HOUR } from './_b8.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';
import { ms, iso, j, pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-UX-010', key: 'b8UxDuplicateSubmit', name: 'Duplicate-Submit Prevention', status: 'ui_untested', limitations: 'The claim-once protocol is tested through the API including parallel claims; the page code that disables the button and sends the token was not run in a browser.' },
  (ctx) => ({
    /** The page asks for a token when a form opens and sends it with the submit. */
    async issue(owner, formKey) { if (!/^[a-z_]{2,40}$/.test(String(formKey || ''))) throw badRequest('formKey invalid'); const token = hex(16); await ctx.db.query('INSERT INTO b8_submit_tokens (token,owner,form_key,status,response,created_at) VALUES ($1,$2,$3,$4,$5,$6)', [token, owner, formKey, 'issued', null, nowIso(ctx)]); return { token, expiresInMs: HOUR }; },
    /** Atomic claim: exactly one caller moves issued -> processing. A second click while processing is told so; a click after completion gets the stored answer back instead of doing the work twice. */
    async begin(owner, token) {
      const row = await one(ctx, 'SELECT * FROM b8_submit_tokens WHERE token=$1', [token]); if (!row || row.owner !== owner) throw forbidden('Unknown submit token'); if (ctx.clock.now() - ms(row.created_at) > HOUR) throw conflict('This form has expired; reload it', 'submit_token_expired');
      if (row.status === 'done') return { replay: true, response: pj(row.response) }; if (row.status === 'processing') throw conflict('Your submission is already being processed', 'submit_in_progress');
      const r = await ctx.db.query("UPDATE b8_submit_tokens SET status='processing' WHERE token=$1 AND status='issued'", [token]); if ((r.rowCount ?? r.changes ?? 1) === 0) throw conflict('Your submission is already being processed', 'submit_in_progress'); return { replay: false };
    },
    async finish(owner, token, response) { await ctx.db.query("UPDATE b8_submit_tokens SET status='done', response=$1, finished_at=$2 WHERE token=$3 AND owner=$4 AND status='processing'", [j(response ?? null), nowIso(ctx), token, owner]); return { ok: true }; },
    /** A failed attempt releases the token so the person can correct and retry. */
    async fail(owner, token) { await ctx.db.query("UPDATE b8_submit_tokens SET status='issued' WHERE token=$1 AND owner=$2 AND status='processing'", [token, owner]); return { ok: true }; },
    /** Runs `work` at most once per token. */
    async once(owner, token, work) { const b = await this.begin(owner, token); if (b.replay) return { ...b.response, replayed: true }; try { const out = await work(); await this.finish(owner, token, out); return out; } catch (e) { await this.fail(owner, token); throw e; } },
    async prune() { const r = await ctx.db.query('DELETE FROM b8_submit_tokens WHERE created_at < $1', [iso(ctx.clock.now() - 24 * HOUR)]); return { removed: r.rowCount ?? r.changes ?? 0 }; },
  }),
);
