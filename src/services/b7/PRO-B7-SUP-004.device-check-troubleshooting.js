import { defineService } from '../../kernel/define.js';
import { rows, one } from './_util.js';
import { sessionFor, preflightOf } from './_support.js';

export default defineService(
  { code: 'PRO-B7-SUP-004', key: 'b7SupDeviceCheck', name: 'Device Check Troubleshooting', status: 'blackbox', limitations: 'The device checks are tested through the API with seeded reports; the browser page was NOT opened in a browser.' },
  (ctx) => ({
    /** The candidate's latest device and browser check explained step by step: which requirement failed and what to tell them, which devices are bound, and any open camera or microphone permission problem. */
    async check(principal, sessionId) {
      const s = await sessionFor(ctx, principal, sessionId); const pf = preflightOf(s); const caps = pf.capabilities || pf.caps || pf; const report = ctx.svc.b7CapabilityDiagnostics.diagnose({ secureContext: caps.secureContext, getUserMedia: caps.getUserMedia ?? caps.camera, webrtc: caps.webrtc ?? caps.rtc, getDisplayMedia: caps.getDisplayMedia ?? caps.screenShare, fullscreen: caps.fullscreen, videoInputs: caps.videoInputs, audioInputs: caps.audioInputs, uplinkKbps: caps.uplinkKbps, browser: caps.browser });
      const stored = await one(ctx, 'SELECT browser,version,score,blockers,at FROM b7_capability_diagnostics WHERE session_id=$1 ORDER BY at DESC LIMIT 1', [sessionId]); const devices = await rows(ctx, 'SELECT role,kind,status,label FROM proctoring_devices WHERE session_id=$1', [sessionId]); const open = await ctx.svc.b7CameraPermissionRecovery.open(sessionId);
      return { diagnosis: { ready: report.ready, score: report.score, failed: report.checks.filter((c) => !c.pass).map((c) => ({ id: c.id, label: c.label, tell: c.remedy, blocks: c.blocker })) }, lastRecordedCheck: stored ? { browser: stored.browser, version: stored.version, score: Number(stored.score), at: stored.at } : null, devices, openPermissionProblems: open };
    },
  }),
);
