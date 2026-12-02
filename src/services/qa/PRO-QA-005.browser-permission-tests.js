import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { record } from './_runs.js';

const CAMS = [{ deviceId: 'cam-a', label: 'Integrated Webcam' }, { deviceId: 'cam-b', label: 'USB Camera' }];
const GOOD = { permission: 'granted', width: 1280, height: 720, fps: 24, framesReceived: 30, luma: 110, lumaStdDev: 30 };

export default defineService(
  { code: 'PRO-QA-005', key: 'permissionTests', name: 'Browser Permission Tests', status: 'blackbox',
    limitations: 'Runs the permission denial / revocation / restoration scenarios through the real server services (pre-flight, camera selection, preview recovery, stream loss and recovery) on a throw-away test session whose exam id starts with "QA-". The browser side is simulated by reports: NO real browser prompt, "Block" click, revoked site setting or operating-system camera privacy switch has been exercised, and browsers differ in what they report after revocation.' },
  (ctx) => ({
    scenarios: () => ['denied_blocks_preflight', 'granted_passes_preflight', 'revoked_mid_exam_then_restored', 'virtual_camera_only_is_refused'],
    async run(principal, sessionId) {
      const s = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1 AND institution_id=$2', [sessionId, principal.inst])).rows[0];
      if (!s) throw badRequest('unknown session');
      if (!String(s.exam_id).startsWith('QA-')) throw conflict('Permission tests only run on examinations whose id starts with QA-', 'not_a_test_exam');
      if (pj(s.policy_snapshot).webcam.mode === 'off') throw conflict('The test exam must have the webcam enabled', 'webcam_off');
      const out = []; const check = async (name, fn) => { try { const r = await fn(); out.push({ name, pass: r === true, detail: r === true ? null : r }); } catch (e) { out.push({ name, pass: false, detail: e.message }); } };
      const S = ctx.svc;
      await check('denied_blocks_preflight', async () => { const r = await S.webcamPreflight.check(s, { permission: 'denied' }); const need = pj(s.policy_snapshot).webcam.mode === 'required'; return need ? (!r.ready && r.issues[0].code === 'permission_not_granted') || 'expected a blocking permission issue' : r.issues.some((i) => i.code === 'permission_not_granted') || 'expected a permission issue'; });
      await check('granted_passes_preflight', async () => (await S.webcamPreflight.check(s, GOOD)).ready || 'good camera should be ready');
      await check('revoked_mid_exam_then_restored', async () => {
        const denied = await S.previewRecovery.recover(s, { permission: 'denied', available: CAMS });
        if (denied.restored !== false || denied.action !== 'grant_permission') return 'denial must ask for permission';
        const back = await S.previewRecovery.recover(s, { permission: 'granted', available: CAMS, previousDeviceId: 'cam-a' });
        return (back.restored === true && back.how === 'same_device') || 'restoration should reuse the previous camera';
      });
      await check('virtual_camera_only_is_refused', async () => { const r = await S.previewRecovery.recover(s, { permission: 'granted', available: [{ deviceId: 'v1', label: 'OBS Virtual Camera' }] }); return (r.restored === false && r.action === 'ask_invigilator') || 'virtual camera must be refused'; });
      const ok = out.every((o) => o.pass);
      await record(ctx, principal, 'browser_permissions', { sessionId }, ok ? 'pass' : 'fail', { scenarios: out });
      return { ok, scenarios: out };
    },
  }),
);
