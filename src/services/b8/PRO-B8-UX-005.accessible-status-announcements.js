import { defineService } from '../../kernel/define.js';
import { need, put, nowIso } from './_b8.js';
import { appFiles } from './_ui.js';
import { badRequest } from '../../kernel/errors.js';

const MSG = {
  loading: ({ what }) => `Loading ${what}`, loaded: ({ what, count }) => (count === 0 ? `No ${what} found` : `${count} ${what} loaded`), saved: ({ what }) => `${what} saved`, failed: ({ what, reason }) => `Could not ${what}${reason ? `: ${reason}` : ''}`,
  warning: ({ text }) => `Warning: ${text}`, time: ({ minutes }) => `${minutes} minute${minutes === 1 ? '' : 's'} remaining`, connection: ({ state }) => (state === 'lost' ? 'Connection lost. Your answers are kept on this device.' : 'Connection restored'), updated: ({ what }) => `${what} updated`,
};
export default defineService(
  { code: 'PRO-B8-UX-005', key: 'b8UxAnnouncements', name: 'Accessible Status Announcements', status: 'ui_untested', limitations: 'Message wording and the static audit (live regions present, announce() used after asynchronous work) are tested. No screen reader was run, so how each message is spoken is untested.' },
  (ctx) => ({
    kinds() { return Object.keys(MSG); },
    /** One wording per situation, so every page speaks the same way; urgent kinds are assertive. */
    message(kind, params = {}) { const f = MSG[kind]; if (!f) throw badRequest(`unknown announcement kind ${kind}`); const clean = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, typeof v === 'number' ? v : String(v ?? '').replace(/[<>]/g, '').slice(0, 120)])); return { text: f(clean), politeness: ['warning', 'time', 'failed'].includes(kind) || (kind === 'connection' && clean.state === 'lost') ? 'assertive' : 'polite' }; },
    checkHtml(name, html) { const f = []; if (!/aria-live=|role=["'](status|alert|log)["']/i.test(html)) f.push({ file: name, severity: 'medium', rule: 'no_live_region', detail: 'The page has no live region; messages added later are silent' }); return f; },
    checkScript(name, js) { const f = []; const usesFetch = /\.(get|post|put|del)\(/.test(js); if (usesFetch && !/announce\(|setStatus\(|liveRegion|aria-live|role['"]?\s*:\s*['"](alert|status)/.test(js)) f.push({ file: name, severity: 'medium', rule: 'async_without_announcement', detail: 'The script calls the API but never announces a result' }); return f; },
    audit(p, { dir } = {}) { need(ctx, p, 'admin.console', 'qa.run'); const files = appFiles(dir); const findings = []; const txt = (n) => files.find((x) => x.name === n)?.text || ''; // the G1 single-page app announces failed calls once, in the API layer (g1-core emits api:error, g1-shell announces it) and each route change
      const central = /bus\.emit\('api:error'/.test(txt('g1-core.js')) && /bus\.on\('api:error'[\s\S]*announce\(/.test(txt('g1-shell.js')) && /afterRender[\s\S]*announce\(/.test(txt('g1-shell.js')); for (const f of files) { if (f.kind === 'html' && !/pair\.html|index\.html/.test(f.name)) { const shellOk = files.some((x) => x.name === 'common.js' && /aria-live/.test(x.text)); if (!shellOk) findings.push(...this.checkHtml(f.name, f.text)); } if (f.kind === 'js' && !/^common\.js$/.test(f.name) && !(central && /^g1-.*\.js$/.test(f.name))) findings.push(...this.checkScript(f.name, f.text)); } const result = { findings, ok: findings.length === 0 }; return put(ctx, 'b8_ui_audits', { kind: 'announcements', findings, ok: result.ok ? 1 : 0, actor: p.userRef, at: nowIso(ctx) }).then(() => result); },
  }),
);
