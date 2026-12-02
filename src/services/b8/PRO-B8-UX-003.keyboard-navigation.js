import { defineService } from '../../kernel/define.js';
import { need, put, nowIso } from './_b8.js';
import { appFiles, lineOf } from './_ui.js';

export default defineService(
  { code: 'PRO-B8-UX-003', key: 'b8UxKeyboard', name: 'Keyboard Navigation Audit', status: 'ui_untested', limitations: 'A static audit (click handlers on non-interactive elements, positive tabindex, links without href, skip link, dialog Escape handling). Tab order and focus movement were not exercised in a browser.' },
  (ctx) => ({
    checkScript(name, js) {
      const f = [];
      for (const m of js.matchAll(/h\(\s*['"](div|span|li|td|tr|p|section|img)['"]\s*,\s*\{([^}]*)\}/g)) { const a = m[2]; if (/\bon(click|mousedown)\s*:/.test(a) && !(/tabindex/i.test(a) && /\bonkeydown\s*:/.test(a) && /role\s*:\s*['"]button['"]/.test(a))) f.push({ file: name, line: lineOf(js, m.index), severity: 'high', rule: 'click_without_keyboard', detail: `h('${m[1]}') reacts to clicks but is not a button: use <button>, or add role="button", tabindex="0" and a key handler` }); }
      for (const m of js.matchAll(/tabindex['"]?\s*[:=]\s*['"]?([1-9]\d*)/gi)) f.push({ file: name, line: lineOf(js, m.index), severity: 'medium', rule: 'positive_tabindex', detail: `tabindex ${m[1]} breaks the natural tab order` });
      for (const m of js.matchAll(/h\(\s*['"]a['"]\s*,\s*\{([^}]*)\}/g)) if (!/\bhref\s*:/.test(m[1])) f.push({ file: name, line: lineOf(js, m.index), severity: 'medium', rule: 'link_without_href', detail: 'An <a> without href is not focusable: use a <button> for actions' });
      if (/role\s*:\s*['"]dialog['"]|<dialog/.test(js) && !/Escape/.test(js)) f.push({ file: name, severity: 'medium', rule: 'dialog_without_escape', detail: 'A dialog is built but Escape is never handled' });
      return f;
    },
    checkHtml(name, html) { const f = []; for (const m of html.matchAll(/<(div|span)\b([^>]*role=["']button["'][^>]*)>/gi)) if (!/tabindex/i.test(m[2])) f.push({ file: name, line: lineOf(html, m.index), severity: 'high', rule: 'button_role_not_focusable', detail: 'role="button" without tabindex' }); for (const m of html.matchAll(/tabindex=["']?([1-9]\d*)/gi)) f.push({ file: name, line: lineOf(html, m.index), severity: 'medium', rule: 'positive_tabindex', detail: `tabindex ${m[1]}` }); for (const m of html.matchAll(/<a\b(?![^>]*\bhref=)[^>]*>/gi)) f.push({ file: name, line: lineOf(html, m.index), severity: 'medium', rule: 'link_without_href', detail: 'Anchor without href' }); return f; },
    audit(p, { dir } = {}) {
      need(ctx, p, 'admin.console', 'qa.run'); const files = appFiles(dir); const findings = []; for (const f of files) { if (f.kind === 'js') findings.push(...this.checkScript(f.name, f.text)); if (f.kind === 'html') findings.push(...this.checkHtml(f.name, f.text)); }
      const shell = files.find((f) => f.name === 'common.js'); if (shell && !/Skip to main content/.test(shell.text)) findings.push({ file: 'common.js', severity: 'high', rule: 'skip_link', detail: 'The shared page shell has no skip-to-content link' });
      const result = { findings, ok: !findings.some((x) => x.severity === 'high') }; return put(ctx, 'b8_ui_audits', { kind: 'keyboard', findings, ok: result.ok ? 1 : 0, actor: p.userRef, at: nowIso(ctx) }).then(() => result);
    },
  }),
);
