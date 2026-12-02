// Pixel and sample redaction for evidence media. PNG is handled natively (no dependencies); JPEG, WebP, video and audio use ffmpeg, called without a shell.
import zlib from 'node:zlib';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 };

export class MediaRedactError extends Error { constructor(code, message) { super(message); this.code = code; } }

/** Decodes an 8-bit, non-interlaced PNG (gray, RGB, gray+alpha, RGBA, or 8-bit palette expanded to RGB). Anything else throws code 'unsupported_png' so the caller can use ffmpeg. */
export function decodePng(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) throw new MediaRedactError('not_png', 'Not a PNG file');
  let pos = 8; let ihdr = null; let plte = null; const idat = [];
  while (pos + 12 <= buf.length) {
    const len = buf.readUInt32BE(pos); const type = buf.toString('ascii', pos + 4, pos + 8); if (pos + 12 + len > buf.length) throw new MediaRedactError('corrupt_png', 'Truncated PNG chunk');
    const data = buf.subarray(pos + 8, pos + 8 + len); if (crc32(buf.subarray(pos + 4, pos + 8 + len)) !== buf.readUInt32BE(pos + 8 + len)) throw new MediaRedactError('corrupt_png', `Bad checksum in ${type}`);
    if (type === 'IHDR') ihdr = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), bitDepth: data[8], colorType: data[9], interlace: data[12] }; else if (type === 'PLTE') plte = data; else if (type === 'IDAT') idat.push(data); else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (!ihdr || !idat.length) throw new MediaRedactError('corrupt_png', 'Missing IHDR or IDAT');
  if (ihdr.interlace !== 0 || ihdr.bitDepth !== 8 || !(ihdr.colorType in CHANNELS || ihdr.colorType === 3)) throw new MediaRedactError('unsupported_png', 'Only 8-bit non-interlaced PNG is handled natively');
  if (ihdr.width < 1 || ihdr.height < 1 || ihdr.width * ihdr.height > 100e6) throw new MediaRedactError('corrupt_png', 'Unreasonable image size');
  const bpp = ihdr.colorType === 3 ? 1 : CHANNELS[ihdr.colorType]; const stride = ihdr.width * bpp; const raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: (stride + 1) * ihdr.height + 16 });
  if (raw.length < (stride + 1) * ihdr.height) throw new MediaRedactError('corrupt_png', 'Not enough pixel data');
  const out = Buffer.alloc(stride * ihdr.height);
  for (let y = 0; y < ihdr.height; y++) {
    const f = raw[y * (stride + 1)]; const src = y * (stride + 1) + 1; const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[dst + x - bpp] : 0; const b = y > 0 ? out[dst - stride + x] : 0; const c = x >= bpp && y > 0 ? out[dst - stride + x - bpp] : 0; let v = raw[src + x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1; else if (f === 4) { const p = a + b - c; const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; } else if (f !== 0) throw new MediaRedactError('corrupt_png', 'Unknown filter');
      out[dst + x] = v & 0xff;
    }
  }
  if (ihdr.colorType === 3) { if (!plte) throw new MediaRedactError('corrupt_png', 'Palette missing'); const rgb = Buffer.alloc(ihdr.width * ihdr.height * 3); for (let i = 0; i < out.length; i++) { const k = out[i] * 3; rgb[i * 3] = plte[k] ?? 0; rgb[i * 3 + 1] = plte[k + 1] ?? 0; rgb[i * 3 + 2] = plte[k + 2] ?? 0; } return { width: ihdr.width, height: ihdr.height, channels: 3, pixels: rgb }; }
  return { width: ihdr.width, height: ihdr.height, channels: bpp, pixels: out };
}

/** Writes a PNG with only the chunks needed to display it: no text, EXIF, time, colour-profile or other ancillary data survives. */
export function encodePng({ width, height, channels, pixels }) {
  const colorType = { 1: 0, 2: 4, 3: 2, 4: 6 }[channels]; const stride = width * channels; const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) { raw[y * (stride + 1)] = 0; pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = colorType; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([PNG_SIG, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Pixel rectangle for a fractional region, clamped to the image. */
export function pixelRect(region, width, height) {
  const x0 = Math.max(0, Math.floor(region.x * width)); const y0 = Math.max(0, Math.floor(region.y * height)); const x1 = Math.min(width, Math.ceil((region.x + region.w) * width)); const y1 = Math.min(height, Math.ceil((region.y + region.h) * height));
  return { x0, y0, x1, y1 };
}
/** Fills each region with solid black (opaque) and re-encodes without metadata. Returns the new file and the number of pixels changed. */
export function redactPng(buf, regions) {
  const img = decodePng(buf); let touched = 0;
  for (const g of regions) { const r = pixelRect(g, img.width, img.height); for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) { const o = (y * img.width + x) * img.channels; for (let c = 0; c < img.channels; c++) img.pixels[o + c] = (img.channels === 2 && c === 1) || (img.channels === 4 && c === 3) ? 255 : 0; touched++; } }
  return { bytes: encodePng(img), pixelsChanged: touched, width: img.width, height: img.height };
}

// ── ffmpeg path ──
const run = (bin, args, { input = null, timeoutMs = 600000, maxBuffer = 256 * 1024 * 1024, encoding = 'buffer' } = {}) => new Promise((resolve, reject) => {
  const p = execFile(bin, args, { timeout: timeoutMs, maxBuffer, encoding, windowsHide: true }, (err, stdout, stderr) => { if (err) { const e = new MediaRedactError(err.code === 'ENOENT' ? 'ffmpeg_unavailable' : 'ffmpeg_failed', err.code === 'ENOENT' ? `${bin} is not installed` : `${path.basename(bin)} failed: ${String(stderr).split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 200)}`); e.cause = err; return reject(e); } resolve({ stdout, stderr }); });
  if (input) p.stdin.end(input);
});
export const ffmpegAvailable = async (bin = 'ffmpeg') => { try { const r = await run(bin, ['-version'], { encoding: 'utf8', timeoutMs: 5000 }); return { available: true, version: String(r.stdout).split('\n')[0] }; } catch { return { available: false }; } };

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/webm': 'webm', 'video/mp4': 'mp4', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a' };
export const isImage = (m) => m.startsWith('image/'); export const isVideo = (m) => m.startsWith('video/'); export const isAudio = (m) => m.startsWith('audio/');
const sec = (ms) => (ms / 1000).toFixed(3);
const between = (r) => (Number.isFinite(r.fromMs) && Number.isFinite(r.toMs) ? `:enable='between(t,${sec(r.fromMs)},${sec(r.toMs)})'` : '');
const num = (n) => Number(n).toFixed(6);

export function buildFilterArgs(mime, { regions = [], mute = [] }) {
  const args = [];
  if (!isAudio(mime) && regions.length) args.push('-vf', regions.map((g) => `drawbox=x=iw*${num(g.x)}:y=ih*${num(g.y)}:w=iw*${num(g.w)}:h=ih*${num(g.h)}:color=black:t=fill${between(g)}`).join(','));
  if (!isImage(mime) && mute.length) args.push('-af', mute.map((m) => `volume=enable='between(t,${sec(m.fromMs)},${sec(m.toMs)})':volume=0`).join(','));
  return args;
}
function codecArgs(mime) {
  if (mime === 'image/jpeg') return ['-c:v', 'mjpeg', '-q:v', '2', '-frames:v', '1']; if (mime === 'image/png') return ['-c:v', 'png', '-frames:v', '1']; if (mime === 'image/webp') return ['-c:v', 'libwebp', '-q:v', '90', '-frames:v', '1'];
  if (mime === 'video/webm') return ['-c:v', 'libvpx', '-crf', '10', '-b:v', '2M', '-c:a', 'libopus']; if (mime === 'video/mp4') return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart'];
  if (mime === 'audio/webm' || mime === 'audio/ogg') return ['-vn', '-c:a', 'libopus']; if (mime === 'audio/mp4') return ['-vn', '-c:a', 'aac', '-movflags', '+faststart'];
  throw new MediaRedactError('unsupported_mime', `No redaction route for ${mime}`);
}
const FORMAT = { 'image/jpeg': 'image2', 'image/png': 'image2', 'image/webp': 'webp', 'video/webm': 'webm', 'video/mp4': 'mp4', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'ipod' };

/** Runs ffmpeg on a private temp directory. Metadata, chapters and encoder tags are dropped. */
export async function ffmpegRedact(bytes, mime, rules, { bin = 'ffmpeg', timeoutMs = 600000 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'redact-')); fs.chmodSync(dir, 0o700);
  try {
    const inp = path.join(dir, `in.${EXT[mime]}`); const out = path.join(dir, `out.${EXT[mime]}`); fs.writeFileSync(inp, bytes, { mode: 0o600 });
    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', inp, '-map', '0:v?', '-map', '0:a?', ...(isAudio(mime) ? ['-map_metadata', '-1'] : ['-map_metadata', '-1']), '-map_chapters', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact', ...buildFilterArgs(mime, rules), ...codecArgs(mime), '-f', FORMAT[mime], out];
    if (isImage(mime)) { const i = args.indexOf('-map'); args.splice(i, 4, '-map', '0:v:0'); }
    await run(bin, args, { timeoutMs, encoding: 'utf8' }); return fs.readFileSync(out);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** Reads what a file really contains: streams, duration and any metadata tags. */
export async function probe(bytes, mime, { bin = 'ffprobe', timeoutMs = 60000 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-')); try { const f = path.join(dir, `p.${EXT[mime]}`); fs.writeFileSync(f, bytes, { mode: 0o600 }); const r = await run(bin, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f], { timeoutMs, encoding: 'utf8' }); const j = JSON.parse(r.stdout); const v = (j.streams || []).find((s) => s.codec_type === 'video'); const a = (j.streams || []).find((s) => s.codec_type === 'audio');
    const tags = { ...(j.format?.tags || {}) }; for (const s of j.streams || []) Object.assign(tags, s.tags || {}); for (const k of Object.keys(tags)) if (/^(duration|handler_name|vendor_id|language|encoder|major_brand|minor_version|compatible_brands)$/i.test(k) || /^(DURATION.*|BPS.*|NUMBER_OF.*|_STATISTICS.*)$/i.test(k)) delete tags[k];
    return { width: v?.width ?? null, height: v?.height ?? null, durationSec: Number(j.format?.duration) || null, hasVideo: !!v, hasAudio: !!a, tags }; } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
/** Decodes one frame near time t and returns the luma of a sub-rectangle (a fraction of the frame, shrunk by `margin` so codec bleed at the edges is ignored). */
export async function regionLuma(bytes, mime, region, tMs = 0, { bin = 'ffmpeg', margin = 0.15 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'luma-')); try { const f = path.join(dir, `l.${EXT[mime]}`); fs.writeFileSync(f, bytes, { mode: 0o600 });
    const mx = region.w * margin, my = region.h * margin; const crop = `crop=w=trunc(iw*${num(region.w - 2 * mx)}/2)*2:h=trunc(ih*${num(region.h - 2 * my)}/2)*2:x=trunc(iw*${num(region.x + mx)}):y=trunc(ih*${num(region.y + my)}),format=gray`;
    const r = await run(bin, ['-v', 'error', ...(isImage(mime) ? [] : ['-ss', sec(tMs)]), '-i', f, '-frames:v', '1', '-vf', crop, '-f', 'rawvideo', '-'], { timeoutMs: 60000 }); const b = r.stdout; if (!b.length) throw new MediaRedactError('verify_failed', 'No frame could be decoded for verification'); let sum = 0, max = 0; for (const v of b) { sum += v; if (v > max) max = v; } return { mean: sum / b.length, max, pixels: b.length }; } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
/** Decodes an audio span to 8 kHz mono and returns its peak and RMS (0 to 32768). */
export async function audioLevel(bytes, mime, fromMs, toMs, { bin = 'ffmpeg' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvl-')); try { const f = path.join(dir, `a.${EXT[mime]}`); fs.writeFileSync(f, bytes, { mode: 0o600 });
    const r = await run(bin, ['-v', 'error', '-ss', sec(fromMs), '-t', sec(toMs - fromMs), '-i', f, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { timeoutMs: 60000 }); const b = r.stdout; const n = b.length >> 1; if (!n) return { peak: 0, rms: 0, samples: 0 }; let peak = 0, sq = 0; for (let i = 0; i < n; i++) { const v = b.readInt16LE(i * 2); const a = Math.abs(v); if (a > peak) peak = a; sq += v * v; } return { peak, rms: Math.sqrt(sq / n), samples: n }; } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
export const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** The same measurement as regionLuma, for PNG, using the built-in decoder: the fallback when ffmpeg is not installed. */
export function pngRegionLuma(bytes, region, { margin = 0.15 } = {}) {
  const img = decodePng(bytes); const mx = region.w * margin, my = region.h * margin; const r = pixelRect({ x: region.x + mx, y: region.y + my, w: region.w - 2 * mx, h: region.h - 2 * my }, img.width, img.height); let sum = 0, max = 0, n = 0;
  for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) { const o = (y * img.width + x) * img.channels; const v = img.channels >= 3 ? 0.2126 * img.pixels[o] + 0.7152 * img.pixels[o + 1] + 0.0722 * img.pixels[o + 2] : img.pixels[o]; sum += v; if (v > max) max = v; n++; }
  return { mean: n ? sum / n : 0, max, pixels: n };
}
