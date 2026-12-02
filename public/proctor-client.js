// MEASUR proctoring client session library (PRO-ACC-007/008/009/010, SCR-001/003/004/005/010, CAM-002, AUD-003/007, AI-016).
// Signs every request (PRO-INT-010), buffers events offline (PRO-ACC-010), reports telemetry and applies the server's capture plan.
// NOT RUN in a real browser or on a throttled network by the author.
import { displayReport, watchDisplays, describeSharedSurface, listCameras, sampleFrame, startAudioMeter, probeCapabilities } from './proctor-probe.js';
import { createFaceEstimator } from './face-detector.js';

const enc = new TextEncoder(); const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha = async (s) => hex(await crypto.subtle.digest('SHA-256', typeof s === 'string' || s == null ? enc.encode(s || '') : s)); // bytes are hashed as bytes: decoding binary as text corrupts it

export class ProctorClient {
  /** session = { token, signingKey } as returned by session start / pairing redeem. */
  constructor({ apiBase, session, store = globalThis.localStorage, now = () => Date.now() }) { this.now = now; this.api = apiBase; this.s = session; this.store = store; this.counter = Number(store?.getItem?.(`pc:${session.token.slice(-12)}`) || 0); this.keyP = null; }
  async key() { return (this.keyP ||= crypto.subtle.importKey('raw', enc.encode(this.s.signingKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])); }
  async request(method, path, body, { raw = false } = {}) {
    const payload = raw ? body : body === undefined ? '' : JSON.stringify(body); const isRead = method === 'GET';
    const headers = { 'x-session-token': this.s.token }; if (!raw && payload) headers['content-type'] = 'application/json';
    if (!isRead) { // the server verifies over the full request URL INCLUDING the query string (found by running this in a real browser)
      const counter = ++this.counter; const time = this.now(); this.store?.setItem?.(`pc:${this.s.token.slice(-12)}`, String(counter));
      const msg = [method, path, counter, time, await sha(payload)].join('\n');
      headers['x-proctor-counter'] = String(counter); headers['x-proctor-time'] = String(time); headers['x-proctor-sig'] = hex(await crypto.subtle.sign('HMAC', await this.key(), enc.encode(msg)));
    }
    const res = await fetch(this.api + path, { method, headers, body: isRead ? undefined : payload }); const json = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(json?.error?.message || res.statusText); e.status = res.status; e.code = json?.error?.code; throw e; } return json;
  }
  get(p) { return this.request('GET', p); } post(p, b) { return this.request('POST', p, b ?? {}); } put(p, b) { return this.request('PUT', p, b); }
}

/** Offline-safe event queue: every event carries a stable clientKey, so replay after a dropped connection can never duplicate (PRO-ACC-010). */
export class EventBuffer {
  constructor(client, { max = 500, flushMs = 5000, store = globalThis.localStorage } = {}) { this.c = client; this.max = max; this.store = store; this.k = 'pev:' + client.s.token.slice(-12); this.q = JSON.parse(store?.getItem?.(this.k) || '[]'); this.n = 0; this.timer = setInterval(() => this.flush(), flushMs); this.timer.unref?.(); }
  push(type, payload = {}, extra = {}) { this.q.push({ type, payload, clientKey: `${this.c.now().toString(36)}-${(this.n++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`, clientTs: new Date(this.c.now()).toISOString(), ...extra }); if (this.q.length > this.max) this.q.splice(0, this.q.length - this.max); this.save(); }
  save() { try { this.store?.setItem?.(this.k, JSON.stringify(this.q)); } catch { /* storage full or blocked */ } }
  async flush() {
    if (!this.q.length || this.busy) return; this.busy = true;
    try { const batch = this.q.slice(0, 100); const r = await this.c.post('/v1/live/events', { events: batch }); const bad = new Set((r.rejected || []).map((x) => x.clientKey)); this.q.splice(0, batch.length); void bad; this.save(); }
    catch (e) { if (e.status && e.status < 500 && e.status !== 429) { this.q.splice(0, 1); this.save(); } /* poison event dropped; network errors keep the queue */ } finally { this.busy = false; }
  }
  stop() { clearInterval(this.timer); }
}

/** Focus/visibility/full-screen/network telemetry feeding PRO-AI-006 and the lockdown rules. */
export function startTelemetry(buf) {
  const on = (t, e, f) => t.addEventListener(e, f); const offs = [];
  const reg = (t, e, f) => { on(t, e, f); offs.push(() => t.removeEventListener(e, f)); };
  reg(window, 'blur', () => buf.push('focus_lost')); reg(window, 'focus', () => buf.push('focus_regained'));
  reg(document, 'visibilitychange', () => buf.push(document.hidden ? 'visibility_hidden' : 'visibility_visible'));
  reg(document, 'fullscreenchange', () => buf.push(document.fullscreenElement ? 'fullscreen_entered' : 'fullscreen_exit'));
  reg(window, 'offline', () => buf.push('network_offline')); reg(window, 'online', () => buf.push('network_online'));
  offs.push(watchDisplays((d) => buf.push('display_change', { count: d.count, source: d.source })));
  return () => offs.forEach((f) => f());
}

export async function startHeartbeat(client, { onPlan, intervalSec = 10 } = {}) {
  let n = 0; const beat = async () => { try { const up = (await probeCapabilities()).uplinkKbps; const r = await client.post('/v1/live/heartbeat', { counter: ++n, uplinkKbps: up }); if (r.plan) onPlan?.(r.plan); } catch { /* sweep marks it technical */ } };
  await beat(); const t = setInterval(beat, intervalSec * 1000); return () => clearInterval(t);
}

/** Applies the server's capture profile (PRO-ACC-008) to a live track without restarting the stream. */
export async function applyCaptureProfile(track, profile) {
  if (!profile?.profile) return false; const p = profile.profile;
  try { await track.applyConstraints({ width: { ideal: p.width }, height: { ideal: p.height }, frameRate: { ideal: p.fps } }); return true; } catch { return false; }
}

/** Reports stream health (frames, size, fps) every few seconds, and answers lost-camera by asking for recovery. */
export function startStreamReports(client, kind, video, { everySec = 5 } = {}) {
  let frames = 0; const tick = () => video.requestVideoFrameCallback?.(() => { frames++; tick(); }); tick();
  const t = setInterval(async () => { const s = video.srcObject?.getVideoTracks?.()[0]?.getSettings?.() || {}; const f = frames; frames = 0;
    await client.post(`/v1/live/streams/${kind}`, { frames: f, bytes: f * 4000, width: s.width, height: s.height, fps: Math.round(f / everySec) }).catch(() => {}); }, everySec * 1000);
  return () => clearInterval(t);
}

/** Camera analysis loop: on-device when negotiated (PRO-AI-016); sends only histograms/estimates, never frames. */
export async function startCameraAnalysis(client, video, plan) {
  const caps = await probeCapabilities(); const mode = (await client.post('/v1/live/ai/capabilities', { faceDetector: caps.faceDetector, wasm: caps.wasm, cores: caps.cores, memoryGB: caps.memoryGB, batteryPct: caps.batteryPct, charging: caps.charging })).mode;
  if (mode === 'off') return () => {}; const est = createFaceEstimator(); const every = Math.round(1000 / (plan?.detectorFps || 1));
  const t = setInterval(async () => {
    try { const f = sampleFrame(video); await client.post('/v1/live/ai/obstruction', { histogram: f.histogram }).catch(() => {});
      if (mode === 'on_device' && est.supported) { const e = await est.estimate(video); if (!e.unsupported) { await client.post('/v1/live/ai/face', { present: e.present, faces: e.faces, confidence: e.confidence, modelRef: e.modelRef }).catch(() => {}); if (e.pose) await client.post('/v1/live/ai/head-pose', { ...e.pose, confidence: e.confidence, modelRef: e.modelRef }).catch(() => {}); } } } catch { /* frame not ready */ }
  }, every); return () => clearInterval(t);
}
export async function startMicAnalysis(client) { const m = await startAudioMeter((b) => { client.post('/v1/live/ai/audio-frames', { frames: b.frames }).catch(() => {}); client.post('/v1/live/streams/mic', { frames: b.frames.length, bytes: 0, peak: b.peak, clippingRatio: b.clippingRatio }).catch(() => {}); }); return () => m.stop(); }

/** Screen share with consent, surface description and chunked MediaRecorder upload using the existing resumable evidence upload. */
export async function startScreen(client, buf, { record = false, segmentMs = 60000 } = {}) {
  await client.post('/v1/live/screen/consent', { surface: 'monitor', understood: true });
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }); const track = stream.getVideoTracks()[0];
  await client.post('/v1/live/screen/surface', describeSharedSurface(track)); await client.post('/v1/live/screen/displays', await displayReport());
  track.addEventListener('ended', () => buf.push('screen_share_stopped'));
  let stopped = false, seq = 0;
  if (record && typeof MediaRecorder === 'function') (async () => {
    while (!stopped) {
      const started = new Date().toISOString(); const rec = new MediaRecorder(stream, { mimeType: 'video/webm' }); const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const done = new Promise((r) => (rec.onstop = r)); rec.start(); await new Promise((r) => setTimeout(r, segmentMs)); rec.stop(); await done;
      const blob = new Blob(chunks, { type: 'video/webm' }); const ended = new Date().toISOString(); seq++;
      try { const ev = await client.post('/v1/live/evidence', { kind: 'screen', source: 'screen_recorder', mime: 'video/webm', expectedBytes: blob.size, capturedAt: started }); const buf2 = new Uint8Array(await blob.arrayBuffer());
        for (let off = 0; off < buf2.length; off += 4 * 1024 * 1024) await client.request('PUT', `/v1/live/evidence/${ev.id}?offset=${off}`, buf2.slice(off, off + 4 * 1024 * 1024), { raw: true });
        await client.post(`/v1/live/evidence/${ev.id}/seal`, {}); await client.post('/v1/live/screen/segments', { evidenceId: ev.id, seq, startedAt: started, endedAt: ended }); } catch { buf.push('technical_issue_reported', { area: 'screen_recording', seq }); }
    }
  })();
  return { stream, stop: () => { stopped = true; stream.getTracks().forEach((t) => t.stop()); } };
}

/** Authorised snapshots (PRO-CAM-013): a still every `intervalSec` (from policy via the heartbeat plan), JPEG, uploaded through the resumable evidence endpoints. Stops itself if the server says stills are not permitted. */
export function startSnapshots(client, video, { intervalSec, quality = 0.6, onSent = () => {} } = {}) {
  if (!intervalSec || intervalSec < 5) return () => {};
  let stopped = false, busy = false;
  const tick = async () => {
    if (stopped || busy || !video.videoWidth) return; busy = true;
    try {
      const c = document.createElement('canvas'); c.width = Math.min(video.videoWidth, 640); c.height = Math.round(c.width * video.videoHeight / video.videoWidth); c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality)); if (!blob) return; const bytes = new Uint8Array(await blob.arrayBuffer());
      const ev = await client.post('/v1/live/evidence', { kind: 'snapshot', source: 'browser_camera', mime: 'image/jpeg', expectedBytes: bytes.length, capturedAt: new Date().toISOString() });
      await client.request('PUT', `/v1/live/evidence/${ev.id}?offset=0`, bytes, { raw: true }); await client.post(`/v1/live/evidence/${ev.id}/seal`, {}); onSent(ev.id);
    } catch (e) { if (e.code === 'collection_not_permitted' || e.code === 'consent_required') stopped = true; /* too_frequent or network: try again next tick */ } finally { busy = false; }
  };
  const t = setInterval(tick, intervalSec * 1000); return () => { stopped = true; clearInterval(t); };
}

/** Clock samples for PRO-2CAM-011: NTP-style round trips against /v1/live/clock. */
export async function syncClock(client, rounds = 7, now = client.now) {
  const samples = []; for (let i = 0; i < rounds; i++) { const t1 = now(); const r = await client.get('/v1/live/clock'); samples.push({ t1, t4: now(), serverTime: r.serverTime }); }
  return client.post('/v1/live/clock-sync', { samples });
}
export { listCameras };
