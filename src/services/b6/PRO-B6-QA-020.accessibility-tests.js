import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { projectRoot, recordRun } from './_util.js';

const attr = (tag, name) => new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag)?.[2] ?? new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag)?.[3] ?? (new RegExp(`\\s${name}(\\s|>|/)`, 'i').test(tag) ? '' : null);

export default defineService(
  { code: 'PRO-B6-QA-020', key: 'b6QaAccessibility', name: 'Static Accessibility Tests', status: 'blackbox',
    limitations: 'Structural checks on the HTML source (language, labels, names, alt text, landmarks, live regions, heading order, focus styles). NOT run: assistive technology (screen reader, switch, magnifier), keyboard traversal in a real browser, rendered colour contrast.' },
  (ctx) => ({
    /** Checks one HTML document against the rules that can be decided from markup. */
    checkHtml(html, file = 'page', scriptText = '') {
      const f = []; const add = (rule, detail) => f.push({ file, rule, detail }); const h = String(html);
      if (!/<html[^>]*\slang\s*=\s*["'][a-z]{2}/i.test(h)) add('html_lang', 'the page has no lang attribute'); if (!/<title>[^<]{3,}<\/title>/i.test(h)) add('title', 'missing or empty <title>');
      if (!/<meta[^>]+name=["']viewport["']/i.test(h)) add('viewport', 'no viewport meta; the page will not scale on phones'); if (/<meta[^>]+viewport[^>]+user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?[\s"']/i.test(h)) add('zoom_blocked', 'zooming is disabled');
      const ids = new Set([...h.matchAll(/\sid\s*=\s*["']([^"']+)["']/g)].map((m) => m[1])); const labelFor = new Set([...h.matchAll(/<label[^>]*\sfor\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]));
      for (const m of h.matchAll(/<(input|select|textarea)\b[^>]*>/gi)) { const t = m[0]; const type = (attr(t, 'type') || 'text').toLowerCase(); if (['hidden', 'submit', 'button', 'reset', 'image'].includes(type)) continue; const id = attr(t, 'id'); const named = attr(t, 'aria-label') || attr(t, 'aria-labelledby') || (id && labelFor.has(id)) || attr(t, 'title'); const wrapped = new RegExp(`<label[^>]*>[^<]*${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(h); if (!named && !wrapped) add('form_label', `${m[1]} ${id ? '#' + id : ''} has no label`); }
      for (const m of h.matchAll(/<img\b[^>]*>/gi)) if (attr(m[0], 'alt') === null) add('img_alt', 'image without alt attribute'); for (const m of h.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) if (!m[2].replace(/<[^>]+>/g, '').trim() && !attr(`<b ${m[1]}>`, 'aria-label')) add('button_name', 'button with no accessible name');
      for (const m of h.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) if (!m[2].replace(/<[^>]+>/g, '').trim() && !attr(`<a ${m[1]}>`, 'aria-label')) add('link_name', 'link with no accessible name'); if (!/<main\b|role=["']main["']/i.test(h)) add('landmark_main', 'no <main> landmark'); if (!/aria-live|role\s*[=:]\s*["'](status|alert)["']/i.test(h + scriptText) && /<script/i.test(h)) add('live_region', 'a scripted page with no status/alert region for announcements');
      const levels = [...h.matchAll(/<h([1-6])\b/gi)].map((m) => Number(m[1])); levels.forEach((l, i) => { if (i && l - levels[i - 1] > 1) add('heading_order', `h${levels[i - 1]} followed by h${l}`); }); if (levels.length && levels[0] !== 1) add('heading_start', 'the first heading is not h1');
      if (/outline\s*:\s*(none|0)\b/i.test(h) && !/:focus(-visible)?\s*\{[^}]*(outline|box-shadow|border)/i.test(h)) add('focus_style', 'focus outline removed with no replacement'); if (/\stabindex\s*=\s*["']?[1-9]/i.test(h)) add('tabindex_positive', 'positive tabindex disturbs the tab order'); return f;
    },
    async run({ root = projectRoot(), dir = 'public' } = {}) {
      const findings = []; const base = path.join(root, dir); const walk = (d) => { if (!fs.existsSync(d)) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.html')) { const html = fs.readFileSync(p, 'utf8'); const scripts = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map((m) => (m[1].startsWith('/') ? path.join(base, m[1]) : path.join(d, m[1]))).filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, 'utf8')).join('\n'); findings.push(...this.checkHtml(html, path.relative(root, p), scripts)); } } }; walk(base);
      await recordRun(ctx, 'qa.accessibility_static', findings.map((x) => ({ kind: x.rule, detail: x.file })), 'system'); return { ok: findings.length === 0, findings };
    },
  }),
);
