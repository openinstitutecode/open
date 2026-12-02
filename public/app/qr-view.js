// Draws a QR code and the phone's coarse preview with DOM calls only (no innerHTML), for the candidate hub.
import { qrMatrix } from '/client/qr.js';
const NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs = {}) => { const e = document.createElementNS(NS, name); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); return e; };

/** A QR code for `text` as an accessible SVG element. */
export function qrNode(text, { scale = 5, margin = 4, label = 'QR code' } = {}) {
  const m = qrMatrix(text); const n = m.length; const size = (n + margin * 2) * scale;
  const svg = el('svg', { xmlns: NS, viewBox: `0 0 ${size} ${size}`, width: size, height: size, role: 'img', 'aria-label': label, 'data-qr-size': n });
  svg.append(el('rect', { width: size, height: size, fill: '#fff' }));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m[y][x]) svg.append(el('rect', { x: (x + margin) * scale, y: (y + margin) * scale, width: scale, height: scale, fill: '#000', 'data-dark': '1' }));
  return svg;
}
/** The 16 by 9 brightness grid the phone reports, drawn as grey squares. */
export function gridNode(values, { columns = 16, rows = 9, cell = 16, label = 'Coarse view from the phone' } = {}) {
  const svg = el('svg', { xmlns: NS, viewBox: `0 0 ${columns * cell} ${rows * cell}`, width: columns * cell, height: rows * cell, role: 'img', 'aria-label': label });
  values.forEach((v, i) => { const g = Math.max(0, Math.min(255, Math.round(v))); svg.append(el('rect', { x: (i % columns) * cell, y: Math.floor(i / columns) * cell, width: cell, height: cell, fill: `rgb(${g},${g},${g})` })); });
  return svg;
}
/** Phone-side measurement of the frames of a video element: brightness, sharpness and the 16 by 9 grid. */
export function measureFrame(video, canvas) {
  const w = 160, h = 90; canvas.width = w; canvas.height = h; const ctx = canvas.getContext('2d', { willReadFrequently: true }); ctx.drawImage(video, 0, 0, w, h); const d = ctx.getImageData(0, 0, w, h).data;
  const lum = new Float32Array(w * h); for (let i = 0; i < w * h; i++) lum[i] = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
  let sum = 0; for (const v of lum) sum += v; const brightness = sum / lum.length; let lap = 0, ln = 0, lsum = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const v = 4 * lum[y * w + x] - lum[y * w + x - 1] - lum[y * w + x + 1] - lum[(y - 1) * w + x] - lum[(y + 1) * w + x]; lsum += v; lap += v * v; ln++; }
  const sharpness = lap / ln - (lsum / ln) ** 2; const grid = []; const cw = w / 16, ch = h / 9;
  for (let gy = 0; gy < 9; gy++) for (let gx = 0; gx < 16; gx++) { let s = 0, c = 0; for (let y = Math.floor(gy * ch); y < Math.floor((gy + 1) * ch); y++) for (let x = Math.floor(gx * cw); x < Math.floor((gx + 1) * cw); x++) { s += lum[y * w + x]; c++; } grid.push(Math.round(s / c)); }
  return { brightness, sharpness, grid };
}
