import { defineService } from '../../kernel/define.js';
import { j, ms, pj, uuid } from '../../kernel/util.js';

export default defineService(
  {
    code: 'PRO-ADM-014', key: 'opsAlerts', name: 'Operational Alerts', status: 'built',
  },
  (ctx) => ({
    /** One open alert per (kind, dedupeKey); repeated failures do not create a flood. */
    async raise(kind, dedupeKey, detail = {}) {
      const open = (await ctx.db.query("SELECT id FROM ops_alerts WHERE kind=$1 AND dedupe_key=$2 AND state='open'", [kind, dedupeKey])).rows[0];
      if (open) return { id: open.id, duplicate: true };
      const id = uuid();
      await ctx.db.query("INSERT INTO ops_alerts (id, kind, dedupe_key, detail, state, created_at) VALUES ($1,$2,$3,$4,'open',$5)", [id, kind, dedupeKey, j(detail), ctx.nowIso()]);
      await ctx.svc.webhooks.enqueue({ payload: { type: 'ops_alert', kind, dedupeKey, detail }, idempotencyKey: `ops:${id}` });
      const a = ctx.svc.delivery.available();
      if (a.ops) await ctx.svc.webhooks.enqueue({ kind: 'notification', target: 'channel:ops', payload: { type: 'ops_alert', subject: `[MEASUR proctoring] ${kind}`, text: `Operational alert ${kind} (${dedupeKey}). ${JSON.stringify(detail).slice(0, 400)}` }, idempotencyKey: `ops:${id}:channel` });
      return { id, duplicate: false };
    },
    async resolve(kind, dedupeKey) {
      const r = await ctx.db.query("UPDATE ops_alerts SET state='resolved', resolved_at=$1 WHERE kind=$2 AND dedupe_key=$3 AND state='open'", [ctx.nowIso(), kind, dedupeKey]);
      return { resolved: r.rowCount };
    },
    async open() {
      return (await ctx.db.query("SELECT * FROM ops_alerts WHERE state='open' ORDER BY created_at DESC")).rows.map((r) => ({ id: r.id, kind: r.kind, dedupeKey: r.dedupe_key, detail: pj(r.detail), createdAt: ms(r.created_at) }));
    },
  }),
);
