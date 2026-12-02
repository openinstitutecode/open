import { defineService } from '../../kernel/define.js';
import { iso, j, uuid } from '../../kernel/util.js';

let seq = 0;
const evId = () => `${Date.now().toString(36).padStart(9, '0')}${(++seq).toString(36).padStart(6, '0')}-${uuid().slice(0, 8)}`;

export default defineService(
  { code: 'PRO-B5-NOT-009', key: 'b5NotifHistory', name: 'Notification Status History', status: 'built' },
  (ctx) => ({
    /** Appends the transition and updates the row in one step: queued → sending → sent → delivered, or failed/suppressed/dead. */
    async transition(id, status, detail = {}, fields = {}) {
      const now = iso(ctx.clock.now()); const sets = ['status=$1', 'updated_at=$2']; const p = [status, now];
      for (const [k, v] of Object.entries(fields)) { p.push(v); sets.push(`${k}=$${p.length}`); }
      p.push(id); await ctx.db.query(`UPDATE b5_notifications SET ${sets.join(', ')} WHERE id=$${p.length}`, p);
      await ctx.db.query('INSERT INTO b5_notification_events (id,notification_id,status,detail,at) VALUES ($1,$2,$3,$4,$5)', [evId(), id, status, j(detail), now]);
    },
    async history(id) { return (await ctx.db.query('SELECT status, detail, at FROM b5_notification_events WHERE notification_id=$1 ORDER BY id', [id])).rows; },
  }),
);
