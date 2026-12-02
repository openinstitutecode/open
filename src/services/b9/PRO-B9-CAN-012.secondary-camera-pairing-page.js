import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, candSession, policyOf, put, rows, one, nowIso, ms, assertNotFinished, recentCount, loadSession, FINISHED } from './_b9.js';

const WINDOW_MS = 10 * 60 * 1000; const MAX_CODES = 6;
const STEPS_PHONE = ['Plug the phone in and turn its screen on.', 'Open the phone camera app and point it at the code on this page, or open the link on the phone.', 'Allow the camera when the phone browser asks.', 'Put the phone where the placement guide shows (next page), then press the button on the phone.'];

export default defineService(
  { code: 'PRO-B9-CAN-012', key: 'b9CanPairing', name: 'Secondary-Camera Pairing Page', status: 'built',
    limitations: 'Tested through the API and in headless Chromium: the page draws the code, an independent decoder (OpenCV) reads it back to the exact link, and a second browser context redeems it as the phone. Never scanned by a real phone camera app or opened in a real phone browser (the existing PRO-2CAM-005 has the same limit).' },
  (ctx) => {
    const devicesOf = async (sessionId) => (await ctx.svc.pairing.devices(sessionId)).filter((d) => d.role === 'secondary_camera');
    return {
      /** Everything the pairing page needs in one answer: whether a second camera is wanted, what stage the candidate is at, the live code's remaining time and what to do next. */
      async status(p, sessionId) {
        const s = await candSession(ctx, p, sessionId); const sec = policyOf(s).secondaryCamera || { mode: 'off' };
        if (sec.mode === 'off') return { sessionId, mode: 'off', required: false, stage: 'not_needed', message: 'This exam does not use a second camera. You can ignore this page.', canCreateCode: false };
        const devs = await devicesOf(sessionId); const active = devs.find((d) => d.status === 'active') || null; const lost = !active ? devs.find((d) => d.status === 'disconnected') || null : null;
        const rem = await ctx.svc.b7PairingExpiry.remaining(sessionId); const issued = await recentCount(ctx, 'b9_pair_events', sessionId, WINDOW_MS, "AND action='code_issued'");
        const finished = FINISHED.includes(s.state);
        const stage = finished ? 'finished' : active ? 'paired' : lost ? 'lost' : rem.active ? 'waiting_for_phone' : 'not_paired';
        const next = { not_paired: 'Press “Show pairing code”, then scan it with your phone.', waiting_for_phone: `Scan the code with your phone. It stops working in ${rem.seconds} seconds.`, paired: 'Your phone is connected. Go to the next page to check its view.', lost: 'Your phone lost its connection. Show a new code and scan it again.', finished: 'Your session has ended.' }[stage];
        const lastSeen = await one(ctx, "SELECT at FROM b9_pair_events WHERE session_id=$1 AND action='paired_seen' ORDER BY at DESC", [sessionId]);
        if (active && !lastSeen) await put(ctx, 'b9_pair_events', { session_id: sessionId, action: 'paired_seen', detail: active.id, at: nowIso(ctx) });
        return { sessionId, mode: sec.mode, required: sec.mode === 'required', stage, message: next, code: { active: rem.active, secondsLeft: rem.seconds }, device: active ? { id: active.id, label: active.label, since: active.boundAt } : null, previousDevice: lost ? { label: lost.label, endedAt: lost.endedAt } : null, canCreateCode: !finished && issued < MAX_CODES, codesLeft: Math.max(0, MAX_CODES - issued), approvedArea: sec.approvedArea || null, steps: STEPS_PHONE };
      },
      /** Issues a pairing code. A new code cancels the last one. Replacing a camera that is already working needs replace:true so a stray click cannot drop it. */
      async createCode(p, sessionId, { replace = false } = {}) {
        const s = await candSession(ctx, p, sessionId); assertNotFinished(s, 'Pairing'); const sec = policyOf(s).secondaryCamera || { mode: 'off' };
        if (sec.mode === 'off') throw conflict('A second camera is not used for this exam', 'secondary_not_enabled');
        const active = (await devicesOf(sessionId)).find((d) => d.status === 'active');
        if (active && replace !== true) throw conflict('A phone is already connected. Choose “use a different phone” if you want to replace it.', 'already_paired');
        if (active && ['active'].includes(s.state) && sec.mode === 'required') throw conflict('The second camera is required and the exam is running. Ask for help instead of replacing it.', 'replace_during_exam');
        if (await recentCount(ctx, 'b9_pair_events', sessionId, WINDOW_MS, "AND action='code_issued'") >= MAX_CODES) { await put(ctx, 'b9_pair_events', { session_id: sessionId, action: 'code_refused', detail: 'rate_limited', at: nowIso(ctx) }); throw conflict(`You have asked for ${MAX_CODES} codes in ten minutes. Wait a few minutes or press “I have a problem”.`, 'too_many_codes'); }
        const c = await ctx.svc.pairing.create(await loadSession(ctx, sessionId), 'secondary_camera');
        await put(ctx, 'b9_pair_events', { session_id: sessionId, action: 'code_issued', detail: replace ? 'replace' : 'first', at: nowIso(ctx) });
        return { url: c.url, expiresInSec: c.expiresInSec, steps: STEPS_PHONE, note: 'Anyone who opens this link can connect a camera to your exam. Do not share it.' };
      },
      /** The candidate removes a phone before the exam starts. During a running exam with a required camera this is refused. */
      async unpair(p, sessionId) {
        const s = await candSession(ctx, p, sessionId); assertNotFinished(s, 'Removing the camera'); const sec = policyOf(s).secondaryCamera || { mode: 'off' };
        const active = (await devicesOf(sessionId)).find((d) => d.status === 'active'); if (!active) throw conflict('No phone is connected', 'not_paired');
        if (sec.mode === 'required' && ['active', 'paused', 'locked'].includes(s.state)) throw conflict('The second camera is required during the exam. Use “I have a problem” if it will not work.', 'camera_required_during_exam');
        await ctx.db.query("UPDATE proctoring_devices SET status='revoked', ended_at=$1 WHERE id=$2 AND status='active'", [nowIso(ctx), active.id]);
        await ctx.svc.sessionToken.revokeAll(sessionId).catch(() => {}); await put(ctx, 'b9_pair_events', { session_id: sessionId, action: 'unpaired', detail: active.id, at: nowIso(ctx) });
        await ctx.svc.auditLog.record({ actor: p.userRef, role: 'candidate', action: 'device.unpair', targetType: 'session', targetId: sessionId, details: { deviceId: active.id } });
        return { removed: true, deviceId: active.id, message: 'The phone was disconnected. Show a new code to connect it again.' };
      },
      async history(p, sessionId) { await ctx.svc.rbac.authorizeCandidate(p, sessionId); return { items: (await rows(ctx, 'SELECT action,detail,at FROM b9_pair_events WHERE session_id=$1 ORDER BY at DESC LIMIT 50', [sessionId])).map((r) => ({ action: r.action, at: r.at })) }; },
    };
  },
);
