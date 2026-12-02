import { defineService } from '../../kernel/define.js';
import { need, recordRun } from './_util.js';

/** What each client is known to provide. Built from vendor documentation, NOT from running those browsers here. */
export const MATRIX = [
  { id: 'chrome-desktop', ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36', report: { browser: { name: 'Chrome', version: '126' }, secureContext: true, getUserMedia: true, getDisplayMedia: true, fullscreen: true, webrtc: true, videoInputs: 1, audioInputs: 1, simultaneousCameras: 1, uplinkKbps: 4000 }, expect: { webcam: true, microphone: true, screen: true, fullscreen: true, webrtc: true, secondary_camera: false } },
  { id: 'firefox-desktop', ua: 'Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0', report: { browser: { name: 'Firefox', version: '127' }, secureContext: true, getUserMedia: true, getDisplayMedia: true, fullscreen: true, webrtc: true, videoInputs: 1, audioInputs: 1, simultaneousCameras: 1, uplinkKbps: 3000 }, expect: { webcam: true, microphone: true, screen: true, webrtc: true } },
  { id: 'safari-mac', ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15', report: { browser: { name: 'Safari', version: '17' }, secureContext: true, getUserMedia: true, getDisplayMedia: true, fullscreen: true, webrtc: true, videoInputs: 1, audioInputs: 1, simultaneousCameras: 1, uplinkKbps: 3000 }, expect: { webcam: true, screen: true } },
  { id: 'android-chrome', ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36', report: { browser: { name: 'Chrome', version: '126' }, secureContext: true, getUserMedia: true, getDisplayMedia: false, fullscreen: true, webrtc: true, videoInputs: 2, audioInputs: 1, simultaneousCameras: 1, uplinkKbps: 2000 }, expect: { webcam: true, screen: false } },
  { id: 'iphone-safari', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1', report: { browser: { name: 'Safari', version: '17' }, secureContext: true, getUserMedia: true, getDisplayMedia: false, fullscreen: false, webrtc: true, videoInputs: 2, audioInputs: 1, simultaneousCameras: 1, uplinkKbps: 2000 }, expect: { webcam: true, screen: false, fullscreen: false } },
  { id: 'old-browser-http', ua: 'Mozilla/5.0 (Windows NT 6.1) AppleWebKit/537.36 Chrome/49.0 Safari/537.36', report: { browser: { name: 'Chrome', version: '49' }, secureContext: false, getUserMedia: false, getDisplayMedia: false, fullscreen: true, webrtc: false, videoInputs: 0, audioInputs: 0, simultaneousCameras: 0 }, expect: { webcam: false, microphone: false, screen: false, webrtc: false } },
];

export default defineService(
  { code: 'PRO-B6-QA-021', key: 'b6QaBrowserMatrix', name: 'Browser Compatibility Matrix Tests', status: 'blackbox',
    limitations: 'The server-side capability rules are tested against the capability reports each browser family is DOCUMENTED to produce. No real Chrome, Firefox, Safari, Android or iOS device was driven; reports from real devices (run public/proctor-probe.js there) must be added to the matrix before a browser is declared supported.' },
  (ctx) => ({
    matrix() { return MATRIX.map((m) => m.id); },
    /** Runs every matrix entry through the capability evaluator and compares with what that client family should be allowed to do. Add real captured reports with `extra`. */
    run(principal, { extra = [] } = {}) {
      need(ctx, principal, 'qa.verify'); const out = []; for (const m of [...MATRIX, ...extra]) { const r = ctx.svc.capabilities.evaluate(m.report, m.ua); const wrong = Object.entries(m.expect).filter(([k, v]) => r.features[k]?.supported !== v).map(([k, v]) => ({ feature: k, expected: v, got: r.features[k]?.supported, reason: r.features[k]?.reason })); out.push({ id: m.id, ok: wrong.length === 0, wrong, mobile: r.mobile, flags: r.flags.map((f) => f.code) }); }
      return recordRun(ctx, 'qa.browser_matrix', out.filter((o) => !o.ok).map((o) => ({ kind: 'matrix_mismatch', detail: o.id })), principal.userRef).then(() => ({ ok: out.every((o) => o.ok), results: out }));
    },
  }),
);
