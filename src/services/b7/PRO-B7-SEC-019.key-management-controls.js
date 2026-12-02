import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { need, rows, nowIso } from './_util.js';
import { ms } from '../../kernel/util.js';

export const MAX_AGE_DAYS = 365;

export default defineService(
  { code: 'PRO-B7-SEC-019', key: 'b7KeyManagement', name: 'Key Management Controls', status: 'built' },
  (ctx) => ({
    fingerprint(buf) { return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16); },
    /** Notes every configured evidence key the first time it is seen (the key bytes are never stored; only a fingerprint). Age is measured from first sight. */
    async observe() {
      const have = new Map((await rows(ctx, 'SELECT key_id,fingerprint FROM b7_key_registry')).map((r) => [r.key_id, r.fingerprint])); const added = [];
      for (const [id, buf] of Object.entries(ctx.config.keys || {})) { const fp = this.fingerprint(buf); if (!have.has(id)) { await ctx.db.query('INSERT INTO b7_key_registry (key_id,purpose,fingerprint,first_seen_at,state,updated_at) VALUES ($1,$2,$3,$4,$5,$6)', [id, 'evidence', fp, nowIso(ctx), id === ctx.config.activeKey ? 'active' : 'retiring', nowIso(ctx)]); added.push(id); } else if (have.get(id) !== fp) return { error: 'key_material_changed', keyId: id }; }
      await ctx.db.query("UPDATE b7_key_registry SET state='retiring', updated_at=$1 WHERE state='active' AND key_id <> $2", [nowIso(ctx), ctx.config.activeKey]); await ctx.db.query("UPDATE b7_key_registry SET state='active', updated_at=$1 WHERE key_id = $2 AND state <> 'active'", [nowIso(ctx), ctx.config.activeKey]); return { added };
    },
    /** Controls: exactly one active key, every key 32 bytes, the active key not older than a year, a retiring key is still held (evidence encrypted under it must stay readable), no two keys identical, key material changes under an id are flagged. */
    async check(principal) {
      need(ctx, principal, 'security.manage'); const o = await this.observe(); const f = []; if (o.error) f.push({ severity: 'critical', code: o.error, keyId: o.keyId }); const keys = ctx.config.keys || {}; const ids = Object.keys(keys);
      if (!keys[ctx.config.activeKey]) f.push({ severity: 'critical', code: 'active_key_missing' }); for (const id of ids) if (keys[id].length !== 32) f.push({ severity: 'critical', code: 'bad_key_length', keyId: id }); const fps = ids.map((id) => this.fingerprint(keys[id])); if (new Set(fps).size !== fps.length) f.push({ severity: 'high', code: 'duplicate_key_material' });
      const reg = await rows(ctx, 'SELECT key_id,state,first_seen_at FROM b7_key_registry ORDER BY first_seen_at'); const active = reg.find((r) => r.state === 'active'); if (active) { const age = Math.floor((ctx.clock.now() - ms(active.first_seen_at)) / 86400000); if (age > MAX_AGE_DAYS) f.push({ severity: 'medium', code: 'active_key_old', keyId: active.key_id, ageDays: age }); }
      const inUse = await rows(ctx, "SELECT DISTINCT enc_key_id FROM proctoring_evidence WHERE state <> 'deleted' AND enc_key_id IS NOT NULL"); for (const r of inUse) if (!keys[r.enc_key_id]) f.push({ severity: 'critical', code: 'evidence_key_missing', keyId: r.enc_key_id }); return { ok: !f.some((x) => ['critical', 'high'].includes(x.severity)), findings: f, inventory: reg.map((r) => ({ keyId: r.key_id, state: r.state, firstSeen: r.first_seen_at })) };
    },
  }),
);
