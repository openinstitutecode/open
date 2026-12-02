import { defineService } from '../../kernel/define.js';

const isMobileUa = (ua) => /Android|iPhone|iPad|iPod/i.test(ua || '');

export default defineService(
  {
    code: 'PRO-CORE-007', key: 'capabilities', name: 'Capability Detection', status: 'blackbox',
    limitations: 'BATCH 3: the browser-side code that completes this feature (public/proctor-probe.js, public/proctor-client.js) is now written but has NOT been run in any real browser, camera, phone or throttled network, so the whole feature is untested end to end. Earlier note: Server-side evaluation of a client-reported capability report, cross-checked against the User-Agent header. The in-browser probe (public/capability-probe.js) is written but has not been run on real devices/browsers in this batch, so reported values are unverified by device testing.',
  },
  () => ({
    /**
     * report: { browser:{name,version}, secureContext, getUserMedia, getDisplayMedia, fullscreen, webrtc,
     *           videoInputs, audioInputs, simultaneousCameras, uplinkKbps }
     * Returns per-feature support with the evidence used. A feature is never "supported" without positive evidence.
     */
    evaluate(report, userAgent = '') {
      const r = report || {};
      const out = {};
      const f = (name, supported, reason) => { out[name] = { supported: !!supported, reason }; };
      const media = r.secureContext === true && r.getUserMedia === true;
      f('webcam', media && r.videoInputs >= 1, !media ? 'camera API unavailable (needs HTTPS and getUserMedia)' : r.videoInputs >= 1 ? 'camera detected' : 'no camera detected');
      f('secondary_camera', media && r.videoInputs >= 2 && r.simultaneousCameras >= 2,
        r.simultaneousCameras >= 2 ? 'two cameras opened simultaneously' : 'cannot open two cameras at once on this client; use a paired companion device');
      f('microphone', media && r.audioInputs >= 1, r.audioInputs >= 1 ? 'microphone detected' : 'no microphone detected');
      f('screen', r.getDisplayMedia === true && !isMobileUa(userAgent), isMobileUa(userAgent) ? 'screen sharing is not available on mobile browsers' : r.getDisplayMedia ? 'getDisplayMedia available' : 'screen capture API unavailable');
      f('fullscreen', r.fullscreen === true, r.fullscreen ? 'fullscreen API available' : 'fullscreen API unavailable');
      f('webrtc', r.webrtc === true, r.webrtc ? 'WebRTC available' : 'WebRTC unavailable');
      const flags = [];
      if (r.browser?.name && userAgent && !new RegExp(r.browser.name.replace(/[^\w]/g, ''), 'i').test(userAgent.replace(/[^\w ]/g, ''))) {
        flags.push({ code: 'client_ua_mismatch', detail: `Reported browser "${r.browser.name}" not found in User-Agent header` });
      }
      if (typeof r.uplinkKbps !== 'number') flags.push({ code: 'uplink_unmeasured', detail: 'Client did not report a bandwidth measurement' });
      return { features: out, flags, uplinkKbps: typeof r.uplinkKbps === 'number' ? r.uplinkKbps : null, mobile: isMobileUa(userAgent) };
    },
  }),
);
