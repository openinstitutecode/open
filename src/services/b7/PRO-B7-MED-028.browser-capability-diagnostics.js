import { defineService } from '../../kernel/define.js';
import { put, rows, nowIso } from './_util.js';

/** Oldest browser major version known to provide everything the exam client needs. Below it the check fails with a plain reason. */
export const MIN_VERSION = { Chrome: 100, Edge: 100, Firefox: 110, Safari: 16 };
const CHECKS = [
  ['secureContext', 'Secure connection (https)', (c) => c.secureContext === true, 'Open the exam from the official https:// link.', true],
  ['getUserMedia', 'Camera and microphone access', (c) => c.getUserMedia === true, 'Use an up-to-date Chrome, Edge, Firefox or Safari.', true],
  ['webrtc', 'Live connection (WebRTC)', (c) => c.webrtc === true, 'Use an up-to-date browser; some school networks also block this.', true],
  ['getDisplayMedia', 'Screen sharing', (c) => c.getDisplayMedia === true, 'Screen sharing is not available on phones or tablets; use a laptop or desktop.', true],
  ['fullscreen', 'Full-screen mode', (c) => c.fullscreen === true, 'Use a desktop browser that supports full screen.', true],
  ['videoInput', 'A camera is connected', (c) => Number(c.videoInputs) >= 1, 'Connect or enable a camera.', true],
  ['audioInput', 'A microphone is connected', (c) => Number(c.audioInputs) >= 1, 'Connect or enable a microphone.', false],
  ['uplink', 'Upload speed of at least 600 kbps', (c) => c.uplinkKbps === undefined || Number(c.uplinkKbps) >= 600, 'Move closer to the router or use a wired connection.', false],
];

export default defineService(
  { code: 'PRO-B7-MED-028', key: 'b7CapabilityDiagnostics', name: 'Browser Capability Diagnostics', status: 'built' },
  (ctx) => ({
    /** Turns a capability report into per-check results with a remedy for each failure, a 0-100 score and the blockers that stop the exam from starting. */
    diagnose(report = {}) {
      const checks = CHECKS.map(([id, label, test, remedy, blocker]) => ({ id, label, pass: !!test(report), remedy, blocker })); const b = report.browser || {}; const name = String(b.name || 'Unknown'); const major = Number.parseInt(b.version, 10);
      const min = MIN_VERSION[name]; if (min && Number.isFinite(major)) checks.push({ id: 'browserVersion', label: `${name} ${min} or newer`, pass: major >= min, remedy: `Update ${name} to the latest version.`, blocker: true });
      const failed = checks.filter((c) => !c.pass); const blockers = failed.filter((c) => c.blocker).map((c) => c.id);
      return { browser: name, version: Number.isFinite(major) ? major : null, checks, blockers, score: Math.round((100 * (checks.length - failed.length)) / checks.length), ready: blockers.length === 0 };
    },
    async record(sessionId, report) { const d = this.diagnose(report); await put(ctx, 'b7_capability_diagnostics', { session_id: sessionId || null, browser: d.browser.slice(0, 40), version: d.version, score: d.score, blockers: d.blockers, at: nowIso(ctx) }); return d; },
    /** Which browsers candidates actually use and how often each is blocked: evidence for what the institution should support. */
    async fleet() { const r = await rows(ctx, 'SELECT browser,version,score,blockers FROM b7_capability_diagnostics'); const out = {}; for (const x of r) { const o = (out[x.browser] ||= { reports: 0, blocked: 0, scoreSum: 0 }); o.reports++; o.scoreSum += Number(x.score); if (JSON.parse(x.blockers).length) o.blocked++; } return Object.entries(out).map(([browser, o]) => ({ browser, reports: o.reports, blockedPercent: Math.round((100 * o.blocked) / o.reports), averageScore: Math.round(o.scoreSum / o.reports) })).sort((a, b) => b.reports - a.reports); },
  }),
);
