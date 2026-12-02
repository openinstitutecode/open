import { defineService } from '../../kernel/define.js';
import { isolatedContext, seedSessions } from './_scenario.js';
import { need, recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B6-QA-015', key: 'b6QaMediaInterruption', name: 'Media Interruption Tests', status: 'built' },
  (ctx) => ({
    /** A stream drops mid-exam: health goes poor and an event is recorded; reconnect attempts are paced and then limited; recovery resets the pacing; ending the session leaves no room, viewer or pending signal behind. */
    async scenario(principal) {
      need(ctx, principal, 'qa.verify'); const clock = { t: Date.now(), now() { return this.t; } }; const iso = await isolatedContext({ clock }); try {
        const S = iso.ctx.svc; const [sid] = await seedSessions(iso.db, { ctx: iso.ctx, count: 1 }); const sess = { id: sid }; const checks = [];
        const h = await S.b6MediaHealth.ingest(sess, { kind: 'primary_cam', iceState: 'failed' }); checks.push({ name: 'a failed ICE state is judged failed and recorded as an event', ok: h.verdict === 'failed' && Number((await iso.db.query("SELECT COUNT(*) AS n FROM proctoring_events WHERE session_id=$1 AND type='stream_quality_poor'", [sid])).rows[0].n) === 1 });
        const a1 = await S.b6ReconnectBackoff.admitReconnect(sid, 'primary_cam'); let early = null; try { await S.b6ReconnectBackoff.admit(sid, 'primary_cam'); } catch (e) { early = e.status; } checks.push({ name: 'an immediate second attempt is refused with 429', ok: a1.attempt === 1 && early === 429 });
        clock.t += 1500; const a2 = await S.b6ReconnectBackoff.admit(sid, 'primary_cam'); clock.t += 1500; let spaced = 0; try { await S.b6ReconnectBackoff.admit(sid, 'primary_cam'); } catch { spaced = 1; } checks.push({ name: 'delay doubles after the second attempt', ok: a2.nextAllowedInMs === 2000 && spaced === 1 });
        await S.b6ReconnectBackoff.succeeded(sid, 'primary_cam'); const again = await S.b6ReconnectBackoff.admit(sid, 'primary_cam'); checks.push({ name: 'recovery resets the pacing', ok: again.attempt === 1 });
        await iso.db.query("INSERT INTO media_rooms (id,session_id,kind,provider,state,created_at) VALUES ('r1',$1,'primary_cam','p2p','live',$2)", [sid, new Date().toISOString()]); await iso.db.query("INSERT INTO media_viewers (id,room_id,user_ref,role,purpose,joined_at) VALUES ('v1','r1','inv','invigilator','monitoring',$1)", [new Date().toISOString()]); await iso.db.query("INSERT INTO media_signals (id,room_id,viewer_id,direction,kind,payload,created_at) VALUES ('sg1','r1','v1','to_publisher','offer','{}',$1)", [new Date().toISOString()]);
        const t = await S.b6StreamTeardown.teardown(sid, 'qa'); const left = Number((await iso.db.query("SELECT (SELECT COUNT(*) FROM media_rooms WHERE state<>'closed')+(SELECT COUNT(*) FROM media_viewers WHERE left_at IS NULL)+(SELECT COUNT(*) FROM media_signals) AS n")).rows[0].n); checks.push({ name: 'teardown closes room, viewer and deletes pending signalling', ok: left === 0 && t.roomsClosed === 1 && t.viewersEnded === 1 });
        await recordRun(ctx, 'qa.media_interruption', checks.filter((c) => !c.ok).map((c) => ({ kind: 'failed', detail: c.name })), principal.userRef); return { ok: checks.every((c) => c.ok), checks };
      } finally { await iso.close(); }
    },
  }),
);
