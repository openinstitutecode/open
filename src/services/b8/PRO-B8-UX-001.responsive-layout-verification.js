import { defineService } from '../../kernel/define.js';
import { need, put, nowIso } from './_b8.js';
import { appFiles, lineOf } from './_ui.js';

export const BREAKPOINT_MAX_FIXED_PX = 480;
export default defineService(
  { code: 'PRO-B8-UX-001', key: 'b8UxResponsive', name: 'Responsive Layout Verification', status: 'ui_untested', limitations: 'A static audit of page markup and stylesheets (viewport declaration, fluid widths, media queries, overflow guards). No page was rendered at real viewport sizes, so visual overflow and wrapping are untested.' },
  (ctx) => ({
    checkHtml(name, html) { const f = []; if (!/<meta[^>]+name=["']viewport["'][^>]+width=device-width/i.test(html)) f.push({ file: name, severity: 'high', rule: 'viewport_meta', detail: 'No <meta name="viewport" content="width=device-width,...">: phones will render a desktop-width page' }); if (/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/i.test(html)) f.push({ file: name, severity: 'high', rule: 'zoom_blocked', detail: 'Pinch zoom is disabled' }); if (/<table\b/i.test(html) && !/overflow-x\s*:\s*auto|class=["'][^"']*scroll/i.test(html)) f.push({ file: name, severity: 'low', rule: 'table_overflow', detail: 'A table without a scroll container can overflow narrow screens' }); return f; },
    checkCss(name, css) {
      const f = []; const stripped = css.replace(/\/\*[\s\S]*?\*\//g, ''); const outside = stripped.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
      for (const m of outside.matchAll(/(?:^|[;{\s])(width|min-width)\s*:\s*(\d{3,4})px/g)) if (Number(m[2]) > BREAKPOINT_MAX_FIXED_PX) f.push({ file: name, severity: 'medium', rule: 'fixed_width', line: lineOf(stripped, m.index), detail: `${m[1]}: ${m[2]}px outside a media query is wider than a 360px phone` });
      if (/\bbody\b[^{]*\{[^}]*overflow-x\s*:\s*hidden/i.test(stripped)) f.push({ file: name, severity: 'medium', rule: 'hidden_overflow', detail: 'overflow-x: hidden on body hides overflow instead of fixing it' });
      const hasMedia = /@media[^{]*(max|min)-width/i.test(stripped); if (!hasMedia && /display\s*:\s*(grid|flex)/.test(stripped)) f.push({ file: name, severity: 'low', rule: 'no_breakpoints', detail: 'Flex/grid layout with no width-based media query' });
      return f;
    },
    audit(p, { dir } = {}) {
      need(ctx, p, 'admin.console', 'qa.run'); const files = appFiles(dir); const findings = [];
      for (const f of files) { if (f.kind === 'html') findings.push(...this.checkHtml(f.name, f.text)); if (f.kind === 'css') findings.push(...this.checkCss(f.name, f.text)); }
      const result = { files: files.length, findings, ok: !findings.some((x) => x.severity === 'high'), note: 'Static audit only; open each page at 360, 768 and 1280 px to confirm.' };
      return put(ctx, 'b8_ui_audits', { kind: 'responsive', findings, ok: result.ok ? 1 : 0, actor: p.userRef, at: nowIso(ctx) }).then(() => result);
    },
  }),
);
