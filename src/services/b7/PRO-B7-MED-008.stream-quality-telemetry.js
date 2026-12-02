import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { put, rows, round, nowIso, stats } from './_util.js';

export const LEVELS = [[85, 'excellent'], [70, 'good'], [50, 'fair'], [0, 'poor']];
const level = (s) => LEVELS.find(([min]) => s >= min)[1];

export default defineService(
  { code: 'PRO-B7-MED-008', key: 'b7StreamQuality', name: 'Stream Quality Telemetry', status: 'built' },
  (ctx) => ({
    /** 0-100 score from round-trip time, loss, jitter, delivered bitrate against target and frozen frames (E-model style penalties, capped per factor). */
    score({ rttMs = null, lossPct = null, jitterMs = null, bitrateKbps = null, targetKbps = null, freezeCount = 0, fps = null, targetFps = null }) {
      const pen = { rtt: rttMs === null ? 0 : Math.min(25, Math.max(0, (rttMs - 100) / 12)), loss: lossPct === null ? 0 : Math.min(40, lossPct * 6), jitter: jitterMs === null ? 0 : Math.min(15, Math.max(0, (jitterMs - 20) / 6)),
        bitrate: bitrateKbps === null || !targetKbps ? 0 : Math.min(25, Math.max(0, (1 - bitrateKbps / targetKbps) * 40)), freeze: Math.min(15, freezeCount * 3), fps: fps === null || !targetFps ? 0 : Math.min(10, Math.max(0, (1 - fps / targetFps) * 20)) };
      const score = Math.max(0, round(100 - Object.values(pen).reduce((a, b) => a + b, 0))); return { score, level: level(score), penalties: Object.fromEntries(Object.entries(pen).map(([k, v]) => [k, round(v)])) };
    },
    async ingest(sessionId, streamKind, metrics) {
      if (!['primary_cam', 'secondary_cam', 'screen', 'mic'].includes(streamKind)) throw badRequest('unknown stream kind');
      for (const k of ['rttMs', 'lossPct', 'jitterMs', 'bitrateKbps', 'fps', 'freezeCount']) if (metrics[k] !== undefined && metrics[k] !== null && (!Number.isFinite(Number(metrics[k])) || Number(metrics[k]) < 0)) throw badRequest(`${k} must be a non-negative number`);
      if (Number(metrics.lossPct) > 100) throw badRequest('lossPct cannot exceed 100');
      const s = this.score(metrics); await put(ctx, 'b7_stream_quality', { session_id: sessionId, stream_kind: streamKind, score: s.score, level: s.level, detail: { ...metrics, penalties: s.penalties }, at: nowIso(ctx) }); return s;
    },
    async timeline(sessionId, streamKind, limit = 200) { return (await rows(ctx, `SELECT stream_kind,score,level,at FROM b7_stream_quality WHERE session_id=$1 ${streamKind ? 'AND stream_kind=$3' : ''} ORDER BY at DESC LIMIT $2`, streamKind ? [sessionId, Math.min(500, limit), streamKind] : [sessionId, Math.min(500, limit)])).reverse(); },
    /** Share of samples at each level plus the worst stretch: what an invigilator needs to judge whether poor video was the candidate's connection. */
    async summary(sessionId) {
      const r = await rows(ctx, 'SELECT stream_kind,score,level,at FROM b7_stream_quality WHERE session_id=$1 ORDER BY at', [sessionId]); const out = {};
      for (const row of r) { const o = (out[row.stream_kind] ||= { samples: 0, scores: [], levels: { excellent: 0, good: 0, fair: 0, poor: 0 }, longestPoorRun: 0, run: 0 }); o.samples++; o.scores.push(Number(row.score)); o.levels[row.level]++; o.run = row.level === 'poor' ? o.run + 1 : 0; o.longestPoorRun = Math.max(o.longestPoorRun, o.run); }
      return Object.fromEntries(Object.entries(out).map(([k, o]) => [k, { samples: o.samples, ...stats(o.scores), levels: o.levels, longestPoorRun: o.longestPoorRun }]));
    },
  }),
);
