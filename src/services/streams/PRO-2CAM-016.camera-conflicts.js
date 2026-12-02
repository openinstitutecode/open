import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-2CAM-016', key: 'cameraConflicts', name: 'Camera Conflict Detection', status: 'blackbox',
    limitations: 'Conflict detection (camera already in use) is tested on reported device states. Real operating systems that lock a camera were not available.', },
  (ctx) => ({
    /** report: { cameras:[{deviceId,label,width,height,opened}], simultaneousCameras } */
    evaluate(report, { companionPaired = false } = {}) {
      const out = [];
      const cams = report?.cameras || [];
      const ids = cams.map((c) => c.deviceId).filter(Boolean);
      if (new Set(ids).size < ids.length) out.push({ code: 'duplicate_device_id', detail: 'Two entries share one camera device id' });
      const labels = cams.map((c) => (c.label || '').toLowerCase()).filter(Boolean);
      if (new Set(labels).size < labels.length) out.push({ code: 'duplicate_label', detail: 'Two cameras report the same name; one may be a virtual or mirrored feed' });
      if (cams.some((c) => /virtual|obs|manycam|snap camera|droidcam|epoccam/i.test(c.label || ''))) out.push({ code: 'virtual_camera_name', detail: 'A camera name suggests a virtual camera driver (a lead for human review, not proof)' });
      if (cams.length >= 2 && !(report.simultaneousCameras >= 2) && !companionPaired) out.push({ code: 'cannot_open_two_cameras', detail: 'This device cannot open two cameras at once; pair a phone as the second camera instead' });
      if (cams.some((c) => c.opened === false && c.error)) out.push({ code: 'camera_in_use', detail: 'A camera could not be opened (it may be in use by another application)' });
      return { conflicts: out, ok: !out.length };
    },
  }),
);
