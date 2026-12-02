import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { attest, latest } from '../../kernel/attest.js';

export default defineService(
  { code: 'PRO-AI-016', key: 'onDevice', name: 'On-Device Processing Option', status: 'built' },
  (ctx) => ({
    /**
     * Pure decision from a client capability report. on_device = analysis runs in the browser and only indicators/histograms leave the device;
     * server_assisted = the client may upload analysis frames to the isolated AI service (PRO-AI-017); off = no analysis.
     */
    decide(settings, caps) {
      if (!settings.ai.acceptClientIndicators) return { mode: 'off', reason: 'policy_has_no_ai_analysis', rawFrames: 'never' };
      const platformDetector = caps.faceDetector === true;
      const wasm = caps.wasm === true && Number(caps.cores) >= 4 && Number(caps.memoryGB) >= 4;
      const battery = typeof caps.batteryPct === 'number' && caps.batteryPct < 20 && caps.charging !== true;
      if ((platformDetector || wasm) && !battery) return { mode: 'on_device', reason: platformDetector ? 'platform_face_detector' : 'wasm_capable_device', rawFrames: 'never' };
      if (settings.webcam.liveView === true || settings.webcam.snapshotIntervalSec > 0) return { mode: 'server_assisted', reason: battery ? 'low_battery' : 'device_too_weak', rawFrames: 'analysis_frames_to_isolated_service' };
      return { mode: 'off', reason: 'device_cannot_analyse_and_policy_forbids_frame_upload', rawFrames: 'never' };
    },
    async negotiate(session, caps) {
      if (!caps || typeof caps !== 'object') throw badRequest('capability report required');
      for (const k of ['cores', 'memoryGB', 'batteryPct']) if (caps[k] !== undefined && !Number.isFinite(caps[k])) throw badRequest(`${k} must be a number`);
      const d = this.decide(pj(session.policy_snapshot), caps);
      await attest(ctx, session.id, 'ai_processing_mode', session.student_ref, { ...d, caps: { faceDetector: !!caps.faceDetector, wasm: !!caps.wasm, cores: caps.cores ?? null, memoryGB: caps.memoryGB ?? null } });
      return d;
    },
    async mode(sessionId) { return (await latest(ctx, sessionId, 'ai_processing_mode'))?.payload.mode ?? 'unnegotiated'; },
    /** Analysis frames may be uploaded only when the negotiated mode says so. */
    async framesAllowed(sessionId) { return (await this.mode(sessionId)) === 'server_assisted'; },
  }),
);
