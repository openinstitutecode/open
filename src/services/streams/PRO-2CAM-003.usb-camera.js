import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { pj, sha256, uuid } from '../../kernel/util.js';
import { attest } from '../../kernel/attest.js';
import { PHONE, VIRTUAL } from './PRO-CAM-002.camera-selection.js';

const BUILT_IN = /(integrated|built-?in|facetime|internal|laptop|front|uvc camera$)/i;
const USB_HINT = /(usb|logitech|c270|c920|c922|brio|razer|lifecam|a4tech|hikvision|anker|elp|jabra|poly)/i;

export default defineService(
  { code: 'PRO-2CAM-003', key: 'usbCamera', name: 'External USB Camera', status: 'blackbox',
    limitations: 'Classification and registration logic is tested with synthetic device lists: it needs the browser to enumerate at least two distinct cameras, rejects virtual and phone-bridge software, registers the second camera as a device of this session and lets the primary browser publish it. Labels are only heuristics (browsers hide labels until permission and vendors name devices inconsistently), and NO real USB camera, hub or operating system has been tried; whether a given browser can open two cameras at once is unverified.' },
  (ctx) => ({
    classify(label) {
      if (VIRTUAL.test(label)) return 'virtual';
      if (PHONE.test(label)) return 'phone_bridge';
      if (USB_HINT.test(label) && !BUILT_IN.test(label)) return 'external_usb_likely';
      if (BUILT_IN.test(label)) return 'built_in_likely';
      return 'unknown';
    },
    evaluate({ devices, primaryDeviceId, simultaneousCameras }) {
      if (!Array.isArray(devices) || devices.length > 20) throw badRequest('devices must list up to 20 cameras');
      const list = devices.map((d) => { if (typeof d?.deviceId !== 'string' || typeof d?.label !== 'string') throw badRequest('each device needs deviceId and label'); return { deviceId: d.deviceId, label: d.label.slice(0, 120), groupId: d.groupId || null, kind: this.classify(d.label) }; });
      const others = list.filter((d) => d.deviceId !== primaryDeviceId);
      const blockers = [];
      if (list.length < 2) blockers.push('only_one_camera_visible');
      if (simultaneousCameras !== undefined && simultaneousCameras < 2) blockers.push('browser_cannot_open_two_cameras');
      const usable = others.filter((d) => !['virtual', 'phone_bridge'].includes(d.kind) && (!d.groupId || !list.some((p) => p.deviceId === primaryDeviceId && p.groupId === d.groupId)));
      if (list.length >= 2 && !usable.length) blockers.push('no_permitted_second_camera');
      return { devices: list, candidates: usable, supported: blockers.length === 0, blockers };
    },
    /** Registers the chosen external camera as the session's secondary camera device (kind "usb"); the primary browser then publishes it. */
    async register(session, { devices, primaryDeviceId, selectedDeviceId, simultaneousCameras }) {
      if (pj(session.policy_snapshot).secondaryCamera.mode === 'off') throw conflict('A second camera is not enabled for this examination', 'secondary_not_enabled');
      const ev = this.evaluate({ devices, primaryDeviceId, simultaneousCameras });
      if (!ev.supported) throw conflict(`External camera cannot be used: ${ev.blockers.join(', ')}`, 'usb_not_supported', ev);
      const chosen = ev.candidates.find((c) => c.deviceId === selectedDeviceId);
      if (!chosen) throw badRequest('selectedDeviceId is not one of the permitted candidates', ev.candidates.map((c) => c.deviceId), 'not_a_candidate');
      await ctx.db.query("UPDATE proctoring_devices SET status='replaced', ended_at=$1 WHERE session_id=$2 AND role='secondary_camera' AND status IN ('active','disconnected')", [ctx.nowIso(), session.id]);
      const id = uuid();
      await ctx.db.query("INSERT INTO proctoring_devices (id, session_id, role, fingerprint_hash, label, kind, status, bound_at) VALUES ($1,$2,'secondary_camera',$3,$4,'usb','active',$5)", [id, session.id, sha256(chosen.deviceId + '|' + chosen.label), chosen.label, ctx.nowIso()]);
      await attest(ctx, session.id, 'usb_camera_registered', session.student_ref, { label: chosen.label, classification: chosen.kind }, id);
      await ctx.record(session.id, { type: 'device_paired', payload: { deviceId: id, role: 'secondary_camera', label: chosen.label, kind: 'usb' } });
      await ctx.svc.auditLog.record({ actor: session.student_ref, role: 'candidate', action: 'device.register_usb', targetType: 'session', targetId: session.id, details: { deviceId: id, label: chosen.label } });
      await ctx.svc.waitingRoom.tryAdmit(session.id);
      return { deviceId: id, label: chosen.label, classification: chosen.kind };
    },
  }),
);
