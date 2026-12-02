import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows, age } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-INV-007', key: 'b8InvSecondary', name: 'Secondary-Camera Monitor', status: 'ui_untested', limitations: 'Device and stream status derivation is tested through the API with seeded rows; the monitor page and the live second-camera video were NOT run in a browser.' },
  (ctx) => ({
    async monitor(p, sessionId) {
      need(ctx, p, 'live.board.view'); const s = await oneScoped(ctx, p, sessionId); const pol = typeof s.policy_snapshot === 'string' ? JSON.parse(s.policy_snapshot) : s.policy_snapshot; const mode = pol?.secondaryCamera?.mode || 'off';
      const devs = await rows(ctx, "SELECT id,label,kind,status,bound_at,ended_at FROM proctoring_devices WHERE session_id=$1 AND role='secondary_camera' ORDER BY bound_at", [sessionId]); const stream = (await rows(ctx, "SELECT state,started_at,last_frame_at,lost_since FROM proctoring_streams WHERE session_id=$1 AND kind='secondary_cam'", [sessionId]))[0];
      const active = devs.find((d) => d.status === 'active'); const issues = []; if (mode === 'required' && !active) issues.push('A secondary camera is required but none is connected');
      if (active && stream?.state === 'lost') issues.push(`Secondary camera feed lost for ${Math.round(age(ctx, stream.lost_since) / 1000)} s`); if (active && stream?.state === 'expected') issues.push('Connected but no video has arrived yet');
      const placement = (await rows(ctx, "SELECT payload FROM proctoring_events WHERE session_id=$1 AND type LIKE 'placement%' ORDER BY seq DESC LIMIT 1", [sessionId]))[0];
      return { sessionId, policy: mode, connected: !!active, device: active ? { label: active.label, kind: active.kind, since: active.bound_at } : null, previousDevices: devs.filter((d) => d.status !== 'active').length, feed: stream ? { state: stream.state, lastFrameAgeMs: age(ctx, stream.last_frame_at) } : { state: 'none' }, placementEvent: !!placement, health: !issues.length ? 'ok' : (mode === 'required' ? 'bad' : 'warn'), issues };
    },
  }),
);
