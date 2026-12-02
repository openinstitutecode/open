import { defineService } from '../../kernel/define.js';
import { one, nowIso, HOUR } from './_b8.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { ms, iso } from '../../kernel/util.js';

export const MAX_BYTES = 20000; export const TTL_MS = 24 * HOUR;
const FORBIDDEN_KEY = /pass(word|phrase)?|secret|token|api[_-]?key|otp|pin|card|authorization/i;
export default defineService(
  { code: 'PRO-B8-UX-016', key: 'b8UxFormState', name: 'Safe Form-State Preservation', status: 'ui_untested', limitations: 'Draft storage rules (versioning, size, forbidden fields, expiry) are tested through the API; restoring a draft into a page after reload was not run in a browser. Exam answers are NOT stored here: they use the answer autosave.' },
  (ctx) => ({
    /** Drafts survive a refresh, a lost connection or a sign-in expiry, but never hold credentials, and a stale tab cannot overwrite a newer draft (expectedVersion). */
    async save(owner, formKey, data, expectedVersion = null) {
      if (!/^[\w.:-]{2,60}$/.test(String(formKey || ''))) throw badRequest('formKey invalid'); if (formKey.startsWith('answers')) throw badRequest('Exam answers use their own autosave', null, 'not_a_draft');
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw badRequest('data must be an object'); for (const k of Object.keys(data)) if (FORBIDDEN_KEY.test(k)) throw badRequest(`field "${k}" cannot be stored in a draft`, null, 'forbidden_field');
      const text = JSON.stringify(data); if (Buffer.byteLength(text) > MAX_BYTES) throw badRequest(`draft is larger than ${MAX_BYTES} bytes`, null, 'draft_too_large');
      const cur = await one(ctx, 'SELECT version FROM b8_form_drafts WHERE owner=$1 AND form_key=$2', [owner, formKey]);
      if (!cur) { await ctx.db.query('INSERT INTO b8_form_drafts (owner,form_key,data,version,updated_at) VALUES ($1,$2,$3,$4,$5)', [owner, formKey, text, 1, nowIso(ctx)]); return { version: 1 }; }
      if (expectedVersion !== null && Number(expectedVersion) !== Number(cur.version)) throw conflict('A newer draft exists (another tab?)', 'draft_conflict', { currentVersion: Number(cur.version) });
      const r = await ctx.db.query('UPDATE b8_form_drafts SET data=$1, version=version+1, updated_at=$2 WHERE owner=$3 AND form_key=$4 AND version=$5', [text, nowIso(ctx), owner, formKey, cur.version]); if ((r.rowCount ?? r.changes ?? 1) === 0) throw conflict('A newer draft exists', 'draft_conflict'); return { version: Number(cur.version) + 1 };
    },
    async load(owner, formKey) { const r = await one(ctx, 'SELECT data,version,updated_at FROM b8_form_drafts WHERE owner=$1 AND form_key=$2', [owner, formKey]); if (!r) return { exists: false }; if (ctx.clock.now() - ms(r.updated_at) > TTL_MS) { await this.discard(owner, formKey); return { exists: false, expired: true }; } return { exists: true, data: JSON.parse(r.data), version: Number(r.version), savedAt: r.updated_at }; },
    async discard(owner, formKey) { const r = await ctx.db.query('DELETE FROM b8_form_drafts WHERE owner=$1 AND form_key=$2', [owner, formKey]); return { removed: r.rowCount ?? r.changes ?? 0 }; },
    async prune() { const r = await ctx.db.query('DELETE FROM b8_form_drafts WHERE updated_at < $1', [iso(ctx.clock.now() - TTL_MS)]); return { removed: r.rowCount ?? r.changes ?? 0 }; },
  }),
);
