import { defineService } from '../../kernel/define.js';
import { need, put, nowIso } from './_b8.js';
import { appFiles, lineOf } from './_ui.js';

export default defineService(
  { code: 'PRO-B8-UX-002', key: 'b8UxLabels', name: 'Accessible Form Labels', status: 'ui_untested', limitations: 'A static audit of HTML and of the h("input", ...) calls in page scripts. Real screen-reader output (NVDA, JAWS, VoiceOver) was not heard.' },
  (ctx) => ({
    checkHtml(name, html) {
      const f = []; const labelFor = new Set([...html.matchAll(/<label[^>]*\sfor=["']([^"']+)["']/gi)].map((m) => m[1]));
      for (const m of html.matchAll(/<(input|select|textarea)\b([^>]*)>/gi)) { const attrs = m[2]; if (/type=["']?(hidden|submit|button|reset|image)/i.test(attrs)) continue; const id = /\sid=["']([^"']+)["']/i.exec(attrs)?.[1]; const named = /aria-label(ledby)?=["'][^"']+["']/i.test(attrs) || (id && labelFor.has(id)); const before = html.slice(0, m.index); const wrapped = /<label\b[^>]*>(?:(?!<\/label>)[\s\S])*$/i.test(before); if (!named && !wrapped) f.push({ file: name, line: lineOf(html, m.index), severity: 'high', rule: 'unlabelled_control', detail: `<${m[1]}> has no label, aria-label or aria-labelledby${/placeholder=/i.test(attrs) ? ' (a placeholder is not a label)' : ''}` }); }
      return f;
    },
    checkScript(name, js) {
      const f = []; const hasLabelFor = /h\(\s*['"]label['"]\s*,\s*\{[^}]*\bfor\s*:/.test(js);
      for (const m of js.matchAll(/h\(\s*['"](input|select|textarea)['"]\s*,\s*\{([^}]*)\}/g)) { const a = m[2]; if (/type\s*:\s*['"](hidden|submit|button)['"]/.test(a)) continue; const named = /['"]aria-label(ledby)?['"]\s*:/.test(a) || (/\bid\s*:/.test(a) && hasLabelFor); if (!named) f.push({ file: name, line: lineOf(js, m.index), severity: 'high', rule: 'unlabelled_control', detail: `h('${m[1]}') has neither aria-label nor an id matched by a label` }); }
      return f;
    },
    audit(p, { dir } = {}) {
      need(ctx, p, 'admin.console', 'qa.run'); const findings = []; for (const f of appFiles(dir)) { if (f.kind === 'html') findings.push(...this.checkHtml(f.name, f.text)); if (f.kind === 'js') findings.push(...this.checkScript(f.name, f.text)); }
      const result = { findings, ok: findings.length === 0 }; return put(ctx, 'b8_ui_audits', { kind: 'labels', findings, ok: result.ok ? 1 : 0, actor: p.userRef, at: nowIso(ctx) }).then(() => result);
    },
  }),
);
