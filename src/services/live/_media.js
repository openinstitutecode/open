import { badRequest, conflict, forbidden, notFound, tooMany } from '../../kernel/errors.js';
import { j, ms, pj, uuid } from '../../kernel/util.js';

export const KINDS = ['primary_cam', 'secondary_cam', 'screen', 'mic'];
export const FINISHED = ['submitted', 'closed', 'terminated', 'abandoned'];
const MAX_VIEWERS = 6, MAX_PAYLOAD = 16384, SIGNALS_PER_MIN = 120, VIEW_CREDENTIAL_SEC = 120;
const PUBLISHER_ROLE = { primary_cam: 'primary', screen: 'primary', mic: 'primary', secondary_cam: 'secondary_camera' };
const VIEW_PERM = { primary_cam: 'live.media.view', secondary_cam: 'live.media.view', screen: 'live.media.view', mic: 'audio.live.view' };

/** Policy gate: may this feed be streamed to staff at all? Pure function of the frozen policy. */
export function gate(settings, kind) {
  if (!settings.liveInvigilation.enabled) return { allowed: false, reason: 'live_invigilation_off' };
  const need = { primary_cam: settings.webcam.mode !== 'off' && settings.webcam.liveView === true, secondary_cam: settings.secondaryCamera.mode !== 'off',
    screen: settings.screen.mode !== 'off', mic: settings.microphone.mode !== 'off' && settings.microphone.liveMonitoring === true }[kind];
  if (!need) return { allowed: false, reason: kind === 'primary_cam' ? 'live_view_not_enabled' : kind === 'mic' ? 'live_audio_not_enabled' : 'stream_off' };
  return { allowed: true };
}

/** Shared signalling mailbox. It never touches media: it relays SDP/ICE between the candidate's publisher and an authorised viewer. */
export function createMedia(ctx) {
  const row = async (sql, p) => (await ctx.db.query(sql, p)).rows[0] || null;
  const media = {
    viewPerm: (kind) => VIEW_PERM[kind],
    publisherRole: (kind) => PUBLISHER_ROLE[kind],
    iceServers: () => ctx.config.media?.iceServers || [],

    async room(sessionId, kind) { return row('SELECT * FROM media_rooms WHERE session_id=$1 AND kind=$2', [sessionId, kind]); },
    async roomById(id) { const r = await row('SELECT * FROM media_rooms WHERE id=$1', [id]); if (!r) throw notFound('No such media room'); return r; },

    async publisherOpen(session, device, kind) {
      if (!KINDS.includes(kind)) throw badRequest(`kind must be one of ${KINDS.join(', ')}`);
      const usbOnPrimary = kind === 'secondary_cam' && device.role === 'primary' && !!(await row("SELECT id FROM proctoring_devices WHERE session_id=$1 AND role='secondary_camera' AND kind='usb' AND status='active'", [session.id]));
      if (device.role !== PUBLISHER_ROLE[kind] && !usbOnPrimary) throw forbidden(`Only the ${PUBLISHER_ROLE[kind]} device may publish ${kind}`, 'device_role');
      if (FINISHED.includes(session.state)) throw conflict('Session is finished', 'session_finished');
      const g = gate(pj(session.policy_snapshot), kind);
      if (!g.allowed) throw conflict(`Live streaming of ${kind} is not enabled by this examination's policy`, g.reason);
      const provider = ctx.config.media?.provider === 'external' && ctx.svc.externalVideo.enabled() && (await ctx.svc.b7MediaProviderOutage?.allow('external') !== false) ? 'external' : 'p2p';
      let r = await this.room(session.id, kind);
      if (!r) {
        const id = uuid();
        await ctx.db.query("INSERT INTO media_rooms (id, session_id, kind, provider, external_room, publisher_device_id, state, created_at) VALUES ($1,$2,$3,$4,$5,$6,'open',$7)",
          [id, session.id, kind, provider, provider === 'external' ? ctx.svc.externalVideo.roomName(session.id, kind) : null, device.id, ctx.nowIso()]);
      } else {
        await ctx.db.query("UPDATE media_rooms SET state='open', provider=$1, publisher_device_id=$2, closed_at=NULL WHERE id=$3", [provider, device.id, r.id]);
      }
      r = await this.room(session.id, kind);
      const out = { roomId: r.id, provider: r.provider, kind };
      if (r.provider === 'external') out.external = { url: ctx.config.media.external.url, token: ctx.svc.externalVideo.joinToken({ room: r.external_room, identity: `pub:${device.id}`, publish: true, subscribe: false }) };
      else out.iceServers = this.iceServers();
      return out;
    },

    async assertPublisher(session, device, kind) {
      const r = await this.room(session.id, kind);
      if (!r || r.state === 'closed') throw conflict('Open the media room first', 'room_not_open');
      if (r.publisher_device_id !== device.id) throw forbidden('This device is not the publisher of that room', 'not_publisher');
      return r;
    },

    async publisherPoll(session, device, kind) {
      const r = await this.assertPublisher(session, device, kind);
      const rows = (await ctx.db.query("SELECT * FROM media_signals WHERE room_id=$1 AND direction='to_publisher' AND consumed_at IS NULL ORDER BY created_at, id", [r.id])).rows;
      for (const s of rows) await ctx.db.query('UPDATE media_signals SET consumed_at=$1 WHERE id=$2 AND consumed_at IS NULL', [ctx.nowIso(), s.id]);
      return { signals: rows.map((s) => ({ id: s.id, viewerId: s.viewer_id, kind: s.kind, payload: pj(s.payload) })) };
    },

    async publisherSend(session, device, kind, { viewerId, kind: k, payload }) {
      const r = await this.assertPublisher(session, device, kind);
      if (!['answer', 'ice'].includes(k)) throw badRequest('publisher may send answer or ice');
      const v = await row('SELECT id FROM media_viewers WHERE id=$1 AND room_id=$2 AND left_at IS NULL', [viewerId, r.id]);
      if (!v) throw conflict('That viewer is not connected', 'no_such_viewer');
      await this._store(r.id, viewerId, 'to_viewer', k, payload);
      if (k === 'answer') await ctx.db.query("UPDATE media_rooms SET state='live' WHERE id=$1 AND state='open'", [r.id]);
      return { sent: true };
    },

    async _store(roomId, viewerId, direction, kind, payload) {
      const text = j(payload);
      if (text.length > MAX_PAYLOAD) throw badRequest('signalling payload too large');
      if (kind !== 'ice' && typeof payload?.sdp !== 'string') throw badRequest('offer/answer payload needs an sdp string');
      const recent = await row("SELECT COUNT(*) AS n FROM media_signals WHERE room_id=$1 AND viewer_id=$2 AND created_at >= $3", [roomId, viewerId, new Date(ctx.clock.now() - 60000).toISOString()]);
      if (Number(recent.n) >= SIGNALS_PER_MIN) throw tooMany('Too many signalling messages', 10);
      await ctx.db.query('INSERT INTO media_signals (id, room_id, viewer_id, direction, kind, payload, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [uuid(), roomId, viewerId, direction, kind, text, ctx.nowIso()]);
    },

    /** Authorises a staff member to view one feed. `extra` lets the feed-specific service add its own conditions before anything is created. */
    async viewerJoin(principal, session, kind, { purpose, extra } = {}) {
      const perm = VIEW_PERM[kind];
      await ctx.svc.rbac.authorize(principal, perm, { sessionId: session.id });
      const g = gate(pj(session.policy_snapshot), kind);
      if (!g.allowed) throw conflict(`This feed is not available for live viewing: ${g.reason}`, g.reason);
      if (typeof purpose !== 'string' || purpose.trim().length < 5) throw badRequest('purpose (at least 5 characters) is required to view a live feed');
      if (extra) await extra();
      const r = await this.room(session.id, kind);
      if (!r || r.state === 'closed') throw conflict('The candidate has not started this feed', 'no_feed');
      const active = await row('SELECT COUNT(*) AS n FROM media_viewers WHERE room_id=$1 AND left_at IS NULL', [r.id]);
      if (Number(active.n) >= MAX_VIEWERS) throw conflict('Too many staff are already viewing this feed', 'viewer_limit');
      const id = uuid();
      await ctx.db.query('INSERT INTO media_viewers (id, room_id, user_ref, role, purpose, joined_at) VALUES ($1,$2,$3,$4,$5,$6)', [id, r.id, principal.userRef, principal.roles[0], purpose.trim().slice(0, 200), ctx.nowIso()]);
      await ctx.record(session.id, { type: 'media_viewer_joined', payload: { kind, viewerId: id, user: principal.userRef, purpose: purpose.trim().slice(0, 200) } });
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'media.view', targetType: 'session', targetId: session.id, details: { kind, viewerId: id, purpose: purpose.trim().slice(0, 200) } });
      const out = { viewerId: id, roomId: r.id, kind, provider: r.provider, state: r.state, ...this.credential(principal, r.id) };
      if (r.provider === 'external') out.external = { url: ctx.config.media.external.url, token: ctx.svc.externalVideo.joinToken({ room: r.external_room, identity: `view:${id}`, publish: false, subscribe: true }) };
      else out.iceServers = this.iceServers();
      return out;
    },
    credential(principal, roomId) {
      const c = ctx.svc.mediaCredentials.issue(principal, { resource: `media:${roomId}`, action: 'view', ttlSec: VIEW_CREDENTIAL_SEC });
      return { credential: c.credential, credentialExpiresInSec: c.expiresInSec };
    },

    async viewerAuth(principal, roomId, viewerId, credential) {
      ctx.svc.mediaCredentials.verify(credential, { resource: `media:${roomId}`, action: 'view', userRef: principal.userRef });
      const r = await this.roomById(roomId);
      const v = await row('SELECT * FROM media_viewers WHERE id=$1 AND room_id=$2', [viewerId, roomId]);
      if (!v || v.user_ref !== principal.userRef || v.left_at) throw forbidden('You are not an active viewer of this feed', 'not_viewer');
      await ctx.svc.rbac.authorize(principal, VIEW_PERM[r.kind], { sessionId: r.session_id }); // an ended assignment or handover ends access immediately
      if (r.state === 'closed') throw conflict('The feed has ended', 'feed_closed');
      return { room: r, viewer: v };
    },
    async viewerSend(principal, roomId, viewerId, credential, { kind, payload }) {
      const { room } = await this.viewerAuth(principal, roomId, viewerId, credential);
      if (!['offer', 'ice'].includes(kind)) throw badRequest('viewer may send offer or ice');
      await this._store(room.id, viewerId, 'to_publisher', kind, payload);
      return { sent: true };
    },
    async viewerPoll(principal, roomId, viewerId, credential) {
      await this.viewerAuth(principal, roomId, viewerId, credential);
      const rows = (await ctx.db.query("SELECT * FROM media_signals WHERE room_id=$1 AND viewer_id=$2 AND direction='to_viewer' AND consumed_at IS NULL ORDER BY created_at, id", [roomId, viewerId])).rows;
      for (const s of rows) await ctx.db.query('UPDATE media_signals SET consumed_at=$1 WHERE id=$2 AND consumed_at IS NULL', [ctx.nowIso(), s.id]);
      return { signals: rows.map((s) => ({ id: s.id, kind: s.kind, payload: pj(s.payload) })) };
    },
    async refresh(principal, roomId, viewerId) {
      const r = await this.roomById(roomId);
      const v = await row('SELECT * FROM media_viewers WHERE id=$1 AND room_id=$2', [viewerId, roomId]);
      if (!v || v.user_ref !== principal.userRef || v.left_at) throw forbidden('You are not an active viewer of this feed', 'not_viewer');
      await ctx.svc.rbac.authorize(principal, VIEW_PERM[r.kind], { sessionId: r.session_id });
      return this.credential(principal, roomId);
    },
    async viewerLeave(principal, roomId, viewerId) {
      const r = await this.roomById(roomId);
      const v = await row('SELECT * FROM media_viewers WHERE id=$1 AND room_id=$2', [viewerId, roomId]);
      if (!v || v.user_ref !== principal.userRef) throw forbidden('Not your viewing session', 'not_viewer');
      if (v.left_at) return { left: true, already: true };
      await ctx.db.query('UPDATE media_viewers SET left_at=$1 WHERE id=$2', [ctx.nowIso(), viewerId]);
      await ctx.record(r.session_id, { type: 'media_viewer_left', payload: { kind: r.kind, viewerId, user: principal.userRef, durationMs: ctx.clock.now() - ms(v.joined_at) } });
      return { left: true };
    },
    async viewers(roomId) {
      return (await ctx.db.query('SELECT id, user_ref, role, purpose, joined_at, left_at FROM media_viewers WHERE room_id=$1 ORDER BY joined_at', [roomId])).rows
        .map((v) => ({ id: v.id, user: v.user_ref, role: v.role, purpose: v.purpose, joinedAt: ms(v.joined_at), leftAt: ms(v.left_at) }));
    },
    /** Closes rooms of finished sessions and of replaced publishers; ends every viewer. Called by the scheduler. */
    async sweep() {
      const rooms = (await ctx.db.query("SELECT r.id, r.session_id, r.kind, r.publisher_device_id, s.state AS sstate, d.status AS dstatus FROM media_rooms r JOIN proctoring_sessions s ON s.id = r.session_id LEFT JOIN proctoring_devices d ON d.id = r.publisher_device_id WHERE r.state <> 'closed'")).rows;
      let closed = 0;
      for (const r of rooms) {
        if (!(FINISHED.includes(r.sstate) || (r.dstatus && r.dstatus !== 'active'))) continue;
        await ctx.db.query("UPDATE media_rooms SET state='closed', closed_at=$1 WHERE id=$2", [ctx.nowIso(), r.id]);
        const open = (await ctx.db.query('SELECT id, user_ref, joined_at FROM media_viewers WHERE room_id=$1 AND left_at IS NULL', [r.id])).rows;
        for (const v of open) {
          await ctx.db.query('UPDATE media_viewers SET left_at=$1 WHERE id=$2', [ctx.nowIso(), v.id]);
          await ctx.record(r.session_id, { type: 'media_viewer_left', payload: { kind: r.kind, viewerId: v.id, user: v.user_ref, reason: 'feed_ended' } });
        }
        closed++;
      }
      return { closed };
    },
  };
  return media;
}
export const mediaFor = (ctx) => (ctx._media ||= createMedia(ctx));
