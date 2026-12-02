// MEASUR proctoring client: measurement helpers (CORE-007, CAM-001/002/008, AUD-001/003/004/007, SCR-004/005, AI-003/005).
// Plain ES module, no dependencies. NOT RUN in a real browser by the author: every function is written against the documented web APIs only.

export async function probeCapabilities() {
  const nav = globalThis.navigator || {};
  const out = { secureContext: !!globalThis.isSecureContext, getUserMedia: !!nav.mediaDevices?.getUserMedia, getDisplayMedia: !!nav.mediaDevices?.getDisplayMedia,
    fullscreen: !!document.documentElement.requestFullscreen, webrtc: typeof RTCPeerConnection === 'function', faceDetector: typeof globalThis.FaceDetector === 'function',
    wasm: typeof WebAssembly === 'object', cores: nav.hardwareConcurrency || null, memoryGB: nav.deviceMemory || null, wakeLock: !!nav.wakeLock,
    videoInputs: 0, audioInputs: 0, simultaneousCameras: 1, browser: { name: browserName(nav.userAgent || '') } };
  try { const devs = await nav.mediaDevices.enumerateDevices(); out.videoInputs = devs.filter((d) => d.kind === 'videoinput').length; out.audioInputs = devs.filter((d) => d.kind === 'audioinput').length; } catch { /* unsupported */ }
  if (out.videoInputs >= 2) out.simultaneousCameras = await canOpenTwoCameras();
  try { const c = await nav.connection; if (c?.downlink) out.uplinkKbps = Math.round(c.downlink * 1000); } catch { /* optional */ }
  try { const b = await nav.getBattery?.(); if (b) { out.batteryPct = Math.round(b.level * 100); out.charging = b.charging; } } catch { /* optional */ }
  return out;
}
const browserName = (ua) => (/Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Other');

async function canOpenTwoCameras() {
  const streams = [];
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').slice(0, 2);
    for (const d of devs) streams.push(await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: d.deviceId } } }));
    return streams.length;
  } catch { return Math.max(1, streams.length); } finally { streams.forEach((s) => s.getTracks().forEach((t) => t.stop())); }
}

export async function listCameras() {
  const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  return devs.map((d) => ({ deviceId: d.deviceId, label: d.label || 'Camera', groupId: d.groupId }));
}
export async function openCamera(deviceId, { width = 1280, height = 720 } = {}) {
  return navigator.mediaDevices.getUserMedia({ video: { ...(deviceId ? { deviceId: { exact: deviceId } } : {}), width: { ideal: width }, height: { ideal: height } }, audio: false });
}

/** Draws one downscaled frame and returns luma statistics and a 16-bin luma histogram. No pixels leave the device. */
export function sampleFrame(video, canvas = document.createElement('canvas')) {
  canvas.width = 64; canvas.height = 36;
  const g = canvas.getContext('2d', { willReadFrequently: true }); g.drawImage(video, 0, 0, 64, 36);
  const { data } = g.getImageData(0, 0, 64, 36); const hist = new Array(16).fill(0); let sum = 0, sumSq = 0; const n = data.length / 4;
  for (let i = 0; i < data.length; i += 4) { const y = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]; sum += y; sumSq += y * y; hist[Math.min(15, y >> 4)]++; }
  const mean = sum / n; return { luma: Math.round(mean), lumaStdDev: Math.round(Math.sqrt(Math.max(0, sumSq / n - mean * mean))), histogram: hist };
}

/** Webcam pre-flight report in the shape PRO-CAM-001 expects. */
export async function webcamPreflight(deviceId) {
  let stream; const report = { permission: 'prompt', framesReceived: 0 };
  try { stream = await openCamera(deviceId); report.permission = 'granted'; } catch (e) { report.permission = e?.name === 'NotAllowedError' ? 'denied' : 'prompt'; return report; }
  const video = document.createElement('video'); video.muted = true; video.srcObject = stream; await video.play().catch(() => {});
  const s = stream.getVideoTracks()[0].getSettings(); report.width = s.width; report.height = s.height; report.fps = s.frameRate;
  let frames = 0; const t0 = performance.now();
  await new Promise((resolve) => { const tick = () => { frames++; if (performance.now() - t0 > 1500) resolve(); else video.requestVideoFrameCallback ? video.requestVideoFrameCallback(tick) : setTimeout(tick, 33); }; tick(); });
  report.framesReceived = frames; report.fps = report.fps || Math.round(frames / 1.5); Object.assign(report, sampleFrame(video));
  stream.getTracks().forEach((t) => t.stop()); return report;
}

/** Microphone level meter: reports RMS per 100 ms frame (0..1); audio itself is never recorded or sent. */
export async function startAudioMeter(onFrames, { frameMs = 100, batch = 50 } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false }, video: false });
  const ctx = new (globalThis.AudioContext || globalThis.webkitAudioContext)(); const an = ctx.createAnalyser(); an.fftSize = 2048; ctx.createMediaStreamSource(stream).connect(an);
  const buf = new Float32Array(an.fftSize); let frames = [], peak = 0, clipped = 0, total = 0;
  const timer = setInterval(() => {
    an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) { s += v * v; peak = Math.max(peak, Math.abs(v)); if (Math.abs(v) >= 0.99) clipped++; total++; }
    frames.push(Math.min(1, Math.sqrt(s / buf.length)));
    if (frames.length >= batch) { onFrames({ frames, peak, clippingRatio: total ? clipped / total : 0 }); frames = []; clipped = 0; total = 0; peak = 0; }
  }, frameMs);
  return { stop: () => { clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); ctx.close(); } };
}

/** Simple voice-activity estimate for PRO-AUD-004: speech-like when energy is above 3x the floor for at least 300 ms. */
export function speechSegments(frames, frameMs = 100) {
  const s = [...frames].sort((a, b) => a - b); const floor = s[Math.floor(s.length / 4)] || 0; const thr = Math.max(0.02, floor * 3);
  const out = []; let start = -1;
  frames.forEach((v, i) => { if (v > thr && start < 0) start = i; if ((v <= thr || i === frames.length - 1) && start >= 0) { if ((i - start) * frameMs >= 300) out.push({ startMs: start * frameMs, endMs: i * frameMs }); start = -1; } });
  return out;
}

/** Display awareness (PRO-SCR-004/005). Uses the Window Management API where present; otherwise reports only what the browser exposes. */
export async function displayReport() {
  let count = 1, layout = [{ w: screen.width, h: screen.height }]; let source = 'screen';
  if (typeof globalThis.getScreenDetails === 'function') { try { const d = await globalThis.getScreenDetails(); count = d.screens.length; layout = d.screens.map((s) => ({ w: s.width, h: s.height, x: s.left, y: s.top, primary: s.isPrimary })); source = 'window-management'; } catch { /* permission denied */ } }
  else if (screen.isExtended === true) { count = 2; source = 'screen.isExtended'; }
  return { count, layout, source };
}
export function watchDisplays(onChange) {
  const handler = async () => onChange(await displayReport()); screen.addEventListener?.('change', handler); globalThis.addEventListener('resize', handler);
  return () => { screen.removeEventListener?.('change', handler); globalThis.removeEventListener('resize', handler); };
}
export function describeSharedSurface(track) { const s = track.getSettings?.() || {}; return { surface: s.displaySurface || 'unknown' }; }
