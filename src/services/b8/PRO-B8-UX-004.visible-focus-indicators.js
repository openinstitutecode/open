import { defineService } from '../../kernel/define.js';
import { need, put, nowIso } from './_b8.js';
import { appFiles, contrast, lineOf } from './_ui.js';

export const MIN_CONTRAST = 3;
export default defineService(
  { code: 'PRO-B8-UX-004', key: 'b8UxFocus', name: 'Visible Focus Indicators', status: 'ui_untested', limitations: 'A static audit of stylesheets (outline removal, :focus-visible rules, focus-ring contrast computed from the declared colours). No browser rendered a focus ring, and colours set by script are not seen.' },
  (ctx) => ({
    checkCss(name, css, { sharedRing = false } = {}) {
      const f = []; const s = css.replace(/\/\*[\s\S]*?\*\//g, ''); const hasRing = sharedRing || /:focus-visible[^{]*\{[^}]*(box-shadow|outline)/i.test(s); // `:focus{outline:none}` is a reset when a :focus-visible ring replaces it
      for (const m of s.matchAll(/([^{}]+)\{([^{}]*)\}/g)) { const sel = m[1].trim(); const body = m[2]; if (/outline\s*:\s*(none|0)\b/i.test(body) && !/box-shadow|border(-color)?\s*:|text-decoration|outline-offset/i.test(body) && !/:focus-visible/.test(sel) && !(hasRing && /:focus\s*$/.test(sel))) f.push({ file: name, severity: 'high', rule: 'outline_removed', line: lineOf(s, m.index), detail: `"${sel}" removes the outline with no replacement indicator` }); }
      const ring = /:focus-visible[^{]*\{([^}]*)\}/i.exec(s); if (!ring && sharedRing) { /* the shared base stylesheet draws the ring for every page */ } else if (!ring) f.push({ file: name, severity: 'high', rule: 'no_focus_visible', detail: 'No :focus-visible rule: keyboard users get only the browser default' });
      else { const col = /outline(?:-color)?\s*:[^;}]*?(#[0-9a-f]{3,6})\b/i.exec(ring[1])?.[1]; const bg = /\bbody\b[^{]*\{[^}]*background(?:-color)?\s*:\s*(#[0-9a-f]{3,6})/i.exec(s)?.[1] || '#ffffff'; if (col) { const c = contrast(col, bg); if (c !== null && c < MIN_CONTRAST) f.push({ file: name, severity: 'high', rule: 'focus_contrast', detail: `Focus ring ${col} on ${bg} has contrast ${c}:1 (needs ${MIN_CONTRAST}:1)` }); } else if (!/box-shadow|outline/i.test(ring[1])) f.push({ file: name, severity: 'medium', rule: 'focus_style_unclear', detail: ':focus-visible rule sets no outline or shadow' }); }
      return f;
    },
    audit(p, { dir } = {}) { need(ctx, p, 'admin.console', 'qa.run'); const files = appFiles(dir).filter((f) => f.kind === 'css'); const base = files.find((f) => /^g1\.css$/.test(f.name)); const sharedRing = !!base && /:focus-visible[^{]*\{[^}]*(box-shadow|outline)/i.test(base.text); const findings = files.flatMap((f) => this.checkCss(f.name, f.text, { sharedRing: sharedRing && f.name !== 'g1.css' })); if (!files.length) findings.push({ file: '(none)', severity: 'high', rule: 'no_stylesheet', detail: 'No stylesheet found' }); const result = { findings, ok: !findings.some((x) => x.severity === 'high') }; return put(ctx, 'b8_ui_audits', { kind: 'focus', findings, ok: result.ok ? 1 : 0, actor: p.userRef, at: nowIso(ctx) }).then(() => result); },
  }),
);
