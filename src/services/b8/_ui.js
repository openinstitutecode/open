import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../public/app');
/** The browser files the UX audits read: [{name, kind, text}]. A test can point `dir` at a folder of hostile samples. */
export function appFiles(dir = APP_DIR) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((n) => /\.(html|js|css)$/.test(n)).sort().map((n) => ({ name: n, kind: n.split('.').pop(), text: fs.readFileSync(path.join(dir, n), 'utf8') }));
}
export const lineOf = (text, idx) => text.slice(0, idx).split('\n').length;
/** relative luminance and contrast ratio (WCAG 2.x) for #rgb / #rrggbb colours */
export function hexToRgb(h) { const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(h).trim()); if (!m) return null; let s = m[1]; if (s.length === 3) s = [...s].map((c) => c + c).join(''); return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)); }
const lin = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
export const luminance = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export function contrast(a, b) { const A = hexToRgb(a), B = hexToRgb(b); if (!A || !B) return null; const [hi, lo] = [luminance(A), luminance(B)].sort((x, y) => y - x); return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100; }
