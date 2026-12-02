import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { iso, j, uuid } from '../../kernel/util.js';

export const STATES = ['prompt', 'denied', 'revoked', 'device_missing', 'in_use', 'blocked_by_policy'];
const BROWSER_STEPS = {
  chrome: ['Select the padlock (or tune icon) at the left of the address bar.', 'Set Microphone to Allow.', 'Select Reload when asked, then return to the exam page.'],
  edge: ['Select the padlock at the left of the address bar.', 'Open Permissions for this site and set Microphone to Allow.', 'Reload the page and return to the exam.'],
  firefox: ['Select the permissions icon at the left of the address bar.', 'Remove the blocked Use the Microphone entry.', 'Reload the page and choose Allow when asked.'],
  safari: ['Open Safari > Settings for This Website.', 'Set Microphone to Allow.', 'Reload the page and return to the exam.'],
  other: ['Open your browser\'s site settings for this page.', 'Allow the microphone for this site.', 'Reload the page and return to the exam.'],
};
const STATE_STEPS = { device_missing: ['Check that a microphone or headset is plugged in and not muted by a hardware switch.', 'Choose it in the microphone list on this page.'], in_use: ['Close other programs using the microphone (video calls, recorders).', 'Then select Try again.'], blocked_by_policy: [] };

export default defineService(
  { code: 'PRO-B6-MED-017', key: 'b6MicRecovery', name: 'Microphone Permission Recovery', status: 'built' },
  (ctx) => ({
    browserOf(ua) { const s = String(ua || ''); return /Edg\//.test(s) ? 'edge' : /Firefox\//.test(s) ? 'firefox' : /Chrome\//.test(s) ? 'chrome' : /Safari\//.test(s) ? 'safari' : 'other'; },
    /** Steps for this browser and failure; after three failed attempts in ten minutes the invigilator is told, because the candidate may need hands-on help. */
    async guide(session, { permission, userAgent }) {
      if (!STATES.includes(permission)) throw badRequest(`permission must be one of ${STATES.join(', ')}`); const browser = this.browserOf(userAgent); const now = ctx.clock.now();
      const steps = permission === 'blocked_by_policy' ? ['The microphone is blocked by your device or organisation settings. Ask the invigilator for help.'] : [...(STATE_STEPS[permission] || []), ...(['denied', 'revoked', 'prompt'].includes(permission) ? BROWSER_STEPS[browser] : [])];
      const recent = Number((await ctx.db.query("SELECT COUNT(*) AS n FROM b6_mic_recovery WHERE session_id=$1 AND state='guided' AND created_at >= $2", [session.id, iso(now - 600000)])).rows[0].n);
      const escalate = recent + 1 >= 3 || permission === 'blocked_by_policy'; const id = uuid();
      await ctx.db.query('INSERT INTO b6_mic_recovery (id,session_id,state,browser,permission,steps,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, session.id, escalate ? 'escalated' : 'guided', browser, permission, j(steps), iso(now)]);
      if (escalate) await ctx.record(session.id, { type: 'mic_lost', source: 'client', payload: { device: 'microphone', permission, needsAssistance: true } }).catch(() => {});
      return { id, browser, steps, escalated: escalate, message: escalate ? 'The invigilator has been told you need help with the microphone.' : null };
    },
    async confirm(session, id) { const r = await ctx.db.query("UPDATE b6_mic_recovery SET state='recovered', resolved_at=$1 WHERE id=$2 AND session_id=$3 AND state IN ('guided','escalated')", [iso(ctx.clock.now()), id, session.id]); return { recovered: !!r.rowCount }; },
    async history(sessionId) { return (await ctx.db.query('SELECT id, state, browser, permission, created_at, resolved_at FROM b6_mic_recovery WHERE session_id=$1 ORDER BY created_at', [sessionId])).rows; },
  }),
);
