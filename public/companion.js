// Phone page for PRO-2CAM-004/005: opened from the QR code (/pair#<token>). Redeems the token, checks the phone, then publishes the rear camera.
// NOT RUN on a real phone by the author.
import { ProctorClient } from './proctor-client.js';
import { MediaPublisher } from './media-publisher.js';

import { measureFrame } from '/app/qr-view.js';

export async function startCompanion({ apiBase, token, label = 'My phone', status }) {
  const redeem = await fetch(`${apiBase}/v1/pair/redeem`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, label, traits: { ua: navigator.userAgent, screen: `${screen.width}x${screen.height}` } }) }).then((r) => r.json());
  if (redeem.error) throw new Error(redeem.error.message);
  const client = new ProctorClient({ apiBase, session: redeem });
  const battery = (await navigator.getBattery?.().catch(() => null)) || {};
  const check = await client.post('/v1/live/companion/phone-check', { wakeLock: !!navigator.wakeLock, rearCamera: true, batteryPct: battery.level !== undefined ? Math.round(battery.level * 100) : undefined, charging: battery.charging, orientation: screen.orientation?.type?.startsWith('landscape') ? 'landscape' : 'portrait' });
  status?.(check);
  const wake = await navigator.wakeLock?.request('screen').catch(() => null);
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  const pub = new MediaPublisher(client, 'secondary_cam', stream); await pub.start();
  let frames = 0; const v = document.createElement('video'); v.muted = true; v.srcObject = stream; await v.play().catch(() => {});
  const counter = () => (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(() => { frames++; counter(); }) : setInterval(() => frames++, 66)); counter();
  const timer = setInterval(async () => {
    const s = stream.getVideoTracks()[0].getSettings(); const b = (await navigator.getBattery?.().catch(() => null)) || {};
    await client.post('/v1/live/streams/secondary_cam', { frames, bytes: frames * 4000, width: s.width, height: s.height, fps: s.frameRate }).catch(() => {});
    await client.post('/v1/live/companion/status', { batteryPct: b.level !== undefined ? Math.round(b.level * 100) : undefined, charging: b.charging, orientation: screen.orientation?.type?.startsWith('landscape') ? 'landscape' : 'portrait' }).catch(() => {});
  }, 10000);
  // PRO-B9-CAN-013: report what this camera sees as numbers (brightness, sharpness and a 16x9 grid); no picture is sent
  const canvas = document.createElement('canvas'); let reports = 0;
  const report = async () => { try { if (v.readyState < 2) return; const m = measureFrame(v, canvas); const s = stream.getVideoTracks()[0].getSettings(); await client.post('/v1/live/companion/frame-check', { width: s.width || v.videoWidth, height: s.height || v.videoHeight, fps: s.frameRate || 0, frames, brightness: m.brightness, sharpness: m.sharpness, grid: m.grid }); reports++; } catch { /* the next report will try again */ } };
  const viewTimer = setInterval(report, 4000); setTimeout(report, 1500);
  return { deviceId: redeem.deviceId, reports: () => reports, report, stop: () => { clearInterval(timer); clearInterval(viewTimer); pub.stop(); wake?.release(); } };
}
