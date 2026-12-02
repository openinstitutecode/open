import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { iso } from '../../kernel/util.js';
import { auditAs, clean, need } from './_util.js';

export default defineService(
  { code: 'PRO-B5-AIM-028', key: 'b5AiKillSwitch', name: 'AI Feature Kill Switch', status: 'built' },
  (ctx) => ({
    /** Disables ONE AI capability (a detector name) or 'all' advisory AI; candidates' sessions, evidence, timers and human invigilation are unaffected. Re-enabling is audited the same way. */
    async set(principal, capability, disabled, reason) {
      need(ctx, principal, 'models.manage'); if (!/^[a-z0-9_]{3,40}$/.test(String(capability))) throw badRequest('capability must be a detector name or "all"'); if (!reason || String(reason).trim().length < 10) throw badRequest('a reason of at least 10 characters is required');
      const ex = (await ctx.db.query('SELECT capability FROM b5_ai_kill_switches WHERE capability=$1', [capability])).rows[0]; const now = iso(ctx.clock.now());
      if (ex) await ctx.db.query('UPDATE b5_ai_kill_switches SET disabled=$1, reason=$2, changed_by=$3, changed_at=$4 WHERE capability=$5', [disabled ? 1 : 0, clean(reason, 300), principal.userRef, now, capability]); else await ctx.db.query('INSERT INTO b5_ai_kill_switches (capability,disabled,reason,changed_by,changed_at) VALUES ($1,$2,$3,$4,$5)', [capability, disabled ? 1 : 0, clean(reason, 300), principal.userRef, now]);
      await auditAs(ctx, principal, disabled ? 'ai.kill_switch.disable' : 'ai.kill_switch.enable', 'ai_capability', capability, { reason: clean(reason, 200) }); return { capability, disabled: !!disabled };
    },
    async isEnabled(detector) { const r = (await ctx.db.query("SELECT capability FROM b5_ai_kill_switches WHERE disabled=1 AND capability IN ($1,'all')", [detector])).rows[0]; return !r; },
    async list() { return (await ctx.db.query('SELECT capability, disabled, reason, changed_by, changed_at FROM b5_ai_kill_switches ORDER BY capability')).rows.map((r) => ({ ...r, disabled: !!Number(r.disabled) })); },
  }),
);
