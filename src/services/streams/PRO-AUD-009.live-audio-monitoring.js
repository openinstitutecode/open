import { defineService } from '../../kernel/define.js';
import { conflict, forbidden } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { mediaFor } from '../live/_media.js';

const KIND = 'mic';
export const MAX_LISTEN_MS = 15 * 60 * 1000;

export default defineService(
  { code: 'PRO-AUD-009', key: 'liveAudio', name: 'Live Audio Monitoring', status: 'blackbox',
    limitations: 'Authorisation and privacy rules are implemented and tested with synthetic SDP: listening only where the exam policy sets microphone.liveMonitoring AND records a written justification, never for a candidate with an approved audio exemption (PRO-AUD-010), a 15-minute listening cap per join, every join/leave audited. The audio transport (public/media-publisher.js, getUserMedia audio over WebRTC) has NOT been run in a real browser; echo, mute and device-switch behaviour are unverified.' },
  (ctx) => ({
    open: (session, device) => mediaFor(ctx).publisherOpen(session, device, KIND),
    poll: (session, device) => mediaFor(ctx).publisherPoll(session, device, KIND),
    answer: (session, device, msg) => mediaFor(ctx).publisherSend(session, device, KIND, msg),
    join: (principal, session, purpose) => mediaFor(ctx).viewerJoin(principal, session, KIND, { purpose, extra: async () => {
      const s = pj(session.policy_snapshot);
      if (!s.privacy.justifications?.microphone || String(s.privacy.justifications.microphone).trim().length < 10) throw conflict('Live listening needs a written justification for the microphone in the exam policy', 'audio_justification_missing');
      const ex = await ctx.svc.audioExceptions.status(session.id);
      if (ex.exempt) throw forbidden('This candidate has an approved audio exemption; audio is not monitored', 'audio_exempt');
    } }),
    /** A listener must re-join after the cap; long, silent listening is not allowed to become routine surveillance. */
    async enforceCap() {
      const rooms = (await ctx.db.query("SELECT r.id FROM media_rooms r WHERE r.kind='mic' AND r.state <> 'closed'")).rows; let ended = 0;
      for (const r of rooms) {
        const open = (await ctx.db.query('SELECT id, joined_at FROM media_viewers WHERE room_id=$1 AND left_at IS NULL', [r.id])).rows;
        for (const v of open) if (ctx.clock.now() - Date.parse(v.joined_at) > MAX_LISTEN_MS) { await ctx.db.query('UPDATE media_viewers SET left_at=$1 WHERE id=$2', [ctx.nowIso(), v.id]); ended++; }
      }
      return { ended };
    },
  }),
);
