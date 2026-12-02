import { defineService } from '../../kernel/define.js';
import { rows, one } from './_util.js';

const ROLE = { primary_cam: ['primary'], screen: ['primary'], mic: ['primary'], secondary_cam: ['secondary_camera', 'primary'] };
const FINISHED = ['submitted', 'closed', 'terminated', 'abandoned'];

export default defineService(
  { code: 'PRO-B7-MED-014', key: 'b7StreamOwnership', name: 'Stream Ownership Validation', status: 'built' },
  (ctx) => ({
    /** A stream is valid only when its session, device, role, room publisher and stream row all agree. Every disagreement is named. */
    async validate({ sessionId, kind, deviceId, roomId = null }) {
      const v = []; const s = await one(ctx, 'SELECT id,state,institution_id FROM proctoring_sessions WHERE id=$1', [sessionId]); if (!s) return { ok: false, violations: ['unknown_session'] };
      if (FINISHED.includes(s.state)) v.push('session_finished'); const d = await one(ctx, 'SELECT id,session_id,role,status,kind FROM proctoring_devices WHERE id=$1', [deviceId]);
      if (!d) v.push('unknown_device'); else { if (d.session_id !== sessionId) v.push('device_belongs_to_another_session'); if (d.status !== 'active') v.push(`device_${d.status}`); if (!(ROLE[kind] || []).includes(d.role)) v.push(`role_${d.role}_may_not_publish_${kind}`); }
      const st = await one(ctx, 'SELECT device_id,state FROM proctoring_streams WHERE session_id=$1 AND kind=$2', [sessionId, kind]); if (st && st.device_id && st.device_id !== deviceId) v.push('stream_registered_to_another_device');
      const room = roomId ? await one(ctx, 'SELECT * FROM media_rooms WHERE id=$1', [roomId]) : await one(ctx, 'SELECT * FROM media_rooms WHERE session_id=$1 AND kind=$2', [sessionId, kind]);
      if (roomId && !room) v.push('unknown_room'); if (room) { if (room.session_id !== sessionId) v.push('room_belongs_to_another_session'); if (room.kind !== kind) v.push('room_kind_mismatch'); if (room.publisher_device_id && room.publisher_device_id !== deviceId) v.push('room_publisher_is_another_device'); }
      return { ok: v.length === 0, violations: v };
    },
    /** Sweeps every open room of a session; used by invigilator tooling and the audit job. */
    async sweep(sessionId) { const rooms = await rows(ctx, "SELECT id,kind,publisher_device_id FROM media_rooms WHERE session_id=$1 AND state='open'", [sessionId]); const out = []; for (const r of rooms) { const x = await this.validate({ sessionId, kind: r.kind, deviceId: r.publisher_device_id, roomId: r.id }); if (!x.ok) out.push({ roomId: r.id, kind: r.kind, ...x }); } return { rooms: rooms.length, violations: out }; },
  }),
);
