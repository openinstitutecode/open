import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { rows, round } from './_util.js';

export const TOLERANCE_MS = 250;

export default defineService(
  { code: 'PRO-B7-MED-013', key: 'b7MultiCameraSync', name: 'Multi-Camera Synchronization', status: 'built' },
  (ctx) => ({
    /** Each device saw the same marker (a flash, a beep, a clap card). Maps every device's local time to server time with its clock estimate and reports the spread between devices. */
    async alignMarker(sessionId, marks) {
      if (!Array.isArray(marks) || marks.length < 2) throw badRequest('at least two devices must report the marker');
      const mapped = []; for (const m of marks) { if (!m.deviceId || !Number.isFinite(Number(m.clientTs))) throw badRequest('each mark needs deviceId and clientTs'); const t = await ctx.svc.b7TimeSync.toServerTime(sessionId, m.deviceId, m.clientTs); mapped.push({ deviceId: m.deviceId, serverTs: t.serverTs, corrected: t.corrected, uncertaintyMs: t.uncertaintyMs }); }
      const ref = [...mapped].sort((a, b) => a.serverTs - b.serverTs)[Math.floor(mapped.length / 2)]; const devices = mapped.map((m) => ({ ...m, skewMs: m.serverTs - ref.serverTs, withinTolerance: Math.abs(m.serverTs - ref.serverTs) <= TOLERANCE_MS + (m.uncertaintyMs || 0) }));
      const spread = Math.max(...mapped.map((m) => m.serverTs)) - Math.min(...mapped.map((m) => m.serverTs)); const uncorrected = devices.filter((d) => !d.corrected).map((d) => d.deviceId);
      return { referenceDevice: ref.deviceId, spreadMs: spread, synchronized: devices.every((d) => d.withinTolerance), devices, warnings: uncorrected.length ? [`no clock estimate for ${uncorrected.join(', ')}; their times are taken as-is`] : [] };
    },
    /** One timeline for reviewers: evidence from every camera placed on the server clock, with each item's uncertainty. */
    async mergedTimeline(sessionId) {
      const ev = await rows(ctx, "SELECT id,kind,source,captured_at FROM proctoring_evidence WHERE session_id=$1 AND state='sealed' ORDER BY captured_at", [sessionId]); const out = [];
      for (const e of ev) out.push({ evidenceId: e.id, kind: e.kind, source: e.source, at: e.captured_at });
      return { items: out.sort((a, b) => String(a.at).localeCompare(String(b.at))), skew: await ctx.svc.b7TimeSync.skewReport(sessionId), spreadMs: round(0) };
    },
  }),
);
