// Dependency-free QR Code encoder (byte mode, error correction M, versions 1-10) used for second-camera pairing (PRO-2CAM-005).
// Works in the browser and in Node. Verified in Node by decoding generated codes with OpenCV (tests/qr.test.js).
const EC = { // version: [ecCodewordsPerBlock, [[blocks, dataCodewordsPerBlock], ...]] for level M
  1: [10, [[1, 16]]], 2: [16, [[1, 28]]], 3: [26, [[1, 44]]], 4: [18, [[2, 32]]], 5: [24, [[2, 43]]], 6: [16, [[4, 27]]],
  7: [18, [[4, 31]]], 8: [22, [[2, 38], [2, 39]]], 9: [22, [[3, 36], [2, 37]]], 10: [26, [[4, 43], [1, 44]]],
};
const ALIGN = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
function rs(data, n) {
  let g = [1];
  for (let i = 0; i < n; i++) { const ng = new Array(g.length + 1).fill(0); for (let j = 0; j < g.length; j++) { ng[j] ^= g[j]; ng[j + 1] ^= mul(g[j], EXP[i]); } g = ng; }
  const r = new Array(n).fill(0);
  for (const d of data) { const f = d ^ r[0]; r.shift(); r.push(0); if (f) for (let i = 0; i < n; i++) r[i] ^= mul(g[i + 1], f); }
  return r;
}
const capacity = (v) => EC[v][1].reduce((s, [b, d]) => s + b * d, 0);

function encodeData(bytes, v) {
  const bits = []; const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(bytes.length, v >= 10 ? 16 : 8); for (const b of bytes) put(b, 8);
  const cap = capacity(v) * 8; put(0, Math.min(4, cap - bits.length)); while (bits.length % 8) bits.push(0);
  const out = []; for (let i = 0; i < bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let p = 0; out.length < capacity(v); p++) out.push(p % 2 ? 0x11 : 0xec);
  const [ecn, groups] = EC[v]; const blocks = []; let pos = 0;
  for (const [count, len] of groups) for (let i = 0; i < count; i++) { const d = out.slice(pos, pos + len); pos += len; blocks.push({ d, e: rs(d, ecn) }); }
  const res = []; const maxd = Math.max(...blocks.map((b) => b.d.length));
  for (let i = 0; i < maxd; i++) for (const b of blocks) if (i < b.d.length) res.push(b.d[i]);
  for (let i = 0; i < ecn; i++) for (const b of blocks) res.push(b.e[i]);
  return res;
}

const MASKS = [(i, j) => (i + j) % 2 === 0, (i) => i % 2 === 0, (i, j) => j % 3 === 0, (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0, (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0, (i, j) => ((((i + j) % 2) + ((i * j) % 3)) % 2) === 0];

function build(codewords, v, mask) {
  const n = 17 + 4 * v; const m = Array.from({ length: n }, () => new Array(n).fill(false)); const fn = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (x, y, dark) => { if (x < 0 || y < 0 || x >= n || y >= n) return; m[y][x] = !!dark; fn[y][x] = true; };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const finder = (cx, cy) => { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4); } };
  finder(3, 3); finder(n - 4, 3); finder(3, n - 4);
  const al = ALIGN[v];
  for (const cy of al) for (const cx of al) {
    if ((cx === 6 && cy === 6) || (cx === 6 && cy === n - 7) || (cx === n - 7 && cy === 6)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  const fmt = (mk) => { // format information, level M
    const data = (0 << 3) | mk; let rem = data; for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537); const bits = ((data << 10) | rem) ^ 0x5412; const b = (i) => (bits >>> i) & 1;
    for (let i = 0; i <= 5; i++) set(8, i, b(i)); set(8, 7, b(6)); set(8, 8, b(7)); set(7, 8, b(8)); for (let i = 9; i < 15; i++) set(14 - i, 8, b(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, b(i)); for (let i = 8; i < 15; i++) set(8, n - 15 + i, b(i)); set(8, n - 8, true);
  };
  fmt(mask);
  if (v >= 7) { let rem = v; for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25); const bits = (v << 12) | rem; for (let i = 0; i < 18; i++) { const c = (bits >>> i) & 1; const a = n - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, c); set(b, a, c); } }
  let k = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j; const up = ((right + 1) & 2) === 0; const y = up ? n - 1 - vert : vert;
      if (!fn[y][x] && k < codewords.length * 8) { m[y][x] = ((codewords[k >>> 3] >>> (7 - (k & 7))) & 1) === 1; k++; }
    }
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fn[y][x] && MASKS[mask](y, x)) m[y][x] = !m[y][x];
  return m;
}

function penalty(m) {
  const n = m.length; let p = 0;
  const runs = (get) => { for (let a = 0; a < n; a++) { let run = 1; for (let b = 1; b < n; b++) { if (get(a, b) === get(a, b - 1)) run++; else { if (run >= 5) p += 3 + run - 5; run = 1; } } if (run >= 5) p += 3 + run - 5; } };
  runs((a, b) => m[a][b]); runs((a, b) => m[b][a]);
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3;
  const pat = [1, 0, 1, 1, 1, 0, 1]; const find = (get) => { for (let a = 0; a < n; a++) for (let b = 0; b <= n - 7; b++) { if (pat.every((v, i) => (get(a, b + i) ? 1 : 0) === v)) { const l = (from, to) => { for (let i = from; i < to; i++) if (i >= 0 && i < n && get(a, i)) return false; return true; }; if (l(b - 4, b) || l(b + 7, b + 11)) p += 40; } } };
  find((a, b) => m[a][b]); find((a, b) => m[b][a]);
  let dark = 0; for (const r of m) for (const c of r) if (c) dark++; p += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return p;
}

/** Returns the module matrix (array of rows of booleans) for the text. Throws if the text does not fit version 10 (213 bytes). */
export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(String(text))];
  let v = 1; while (v <= 10 && bytes.length + (v >= 10 ? 4 : 3) > capacity(v)) v++;
  if (v > 10) throw new Error('QR payload too long');
  const cw = encodeData(bytes, v); let best = null, bp = Infinity;
  for (let mask = 0; mask < 8; mask++) { const m = build(cw, v, mask); const p = penalty(m); if (p < bp) { bp = p; best = m; } }
  return best;
}
/** Accessible SVG with a quiet zone; `label` becomes the title/aria-label (a code alone is not readable by a screen reader). */
export function qrSvg(text, { scale = 4, margin = 4, label = 'QR code' } = {}) {
  const m = qrMatrix(text); const n = m.length + margin * 2; let d = '';
  m.forEach((row, y) => { let x = 0; while (x < row.length) { if (row[x]) { let w = 1; while (x + w < row.length && row[x + w]) w++; d += `M${x + margin} ${y + margin}h${w}v1h-${w}z`; x += w; } else x++; } });
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${n * scale}" height="${n * scale}" role="img" aria-label="${esc(label)}" shape-rendering="crispEdges"><title>${esc(label)}</title><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

/** Same picture as qrSvg, returned as a DOM node parsed as SVG (never assigned through innerHTML, so no markup is ever interpreted as HTML). */
export function qrNode(text, opts) {
  const doc = new DOMParser().parseFromString(qrSvg(text, opts), 'image/svg+xml');
  return document.importNode(doc.documentElement, true);
}
