import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { iso as isoT, uuid } from '../../kernel/util.js';
import { isolatedContext, seedSessions, recordPerf, drive } from './_scenario.js';
import { stats, need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-PERF-007', key: 'b6MediaLoad', name: 'Media Signalling Load Test', status: 'blackbox',
    limitations: 'This drives the signalling plane (rooms, viewers, offer/answer/ICE messages, capacity admission) at N rooms. It does NOT move media: concurrent video/audio streams through a real TURN/SFU relay were never generated, so no relay capacity figure exists and none is claimed.' },
  (ctx) => ({
    async run(principal, { rooms = 100, viewersPerRoom = 2, messagesPerViewer = 20, concurrency = 16 } = {}) {
      need(ctx, principal, 'perf.run'); if (rooms * viewersPerRoom > 5000) throw badRequest('capped at 5,000 viewers'); const t0 = Date.now(); const iso = await isolatedContext(); try {
        const ids = await seedSessions(iso.db, { ctx: iso.ctx, count: rooms }); const q = iso.db.query.bind(iso.db); const now = () => isoT(Date.now()); const roomIds = [];
        const open = await drive(rooms, concurrency, async (i) => { const rid = uuid(); roomIds.push(rid); await q("INSERT INTO media_rooms (id,session_id,kind,provider,state,created_at) VALUES ($1,$2,'primary_cam','p2p','live',$3)", [rid, ids[i], now()]); for (let v = 0; v < viewersPerRoom; v++) await q("INSERT INTO media_viewers (id,room_id,user_ref,role,purpose,joined_at) VALUES ($1,$2,$3,'invigilator','monitoring',$4)", [uuid(), rid, `inv${v}`, now()]); });
        const signal = await drive(roomIds.length * viewersPerRoom * messagesPerViewer, concurrency, async (i) => { const rid = roomIds[i % roomIds.length]; await q("INSERT INTO media_signals (id,room_id,viewer_id,direction,kind,payload,created_at) VALUES ($1,$2,'v','to_publisher','ice',$3,$4)", [uuid(), rid, '{"c":"candidate"}', now()]); });
        const cap = await iso.ctx.svc.b6MediaCapacity.snapshot(); const teardown = await drive(rooms, concurrency, (i) => iso.ctx.svc.b6StreamTeardown.teardown(ids[i], 'load_test'));
        const results = { rooms, viewers: rooms * viewersPerRoom, openRooms: { wallMs: open.wallMs, latencyMs: stats(open.lat) }, signals: { count: signal.lat.length, perSec: signal.throughput * 1000 / 1000, latencyMs: stats(signal.lat), errors: signal.errors }, capacityAtPeak: { level: cap.level, utilisation: cap.utilisation }, teardown: { wallMs: teardown.wallMs, errors: teardown.errors }, relayCapacityMeasured: false };
        const id = await recordPerf(ctx, { kind: 'media_signalling_load', params: { rooms, viewersPerRoom, messagesPerViewer, concurrency }, results, ok: signal.errors + open.errors + teardown.errors === 0, durationMs: Date.now() - t0, runBy: principal.userRef }); return { id, ...results };
      } finally { await iso.close(); }
    },
  }),
);
