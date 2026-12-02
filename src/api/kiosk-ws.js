// PRO-KSK-008 live channel: a minimal RFC 6455 WebSocket endpoint at /v1/live/kiosk/ws, no dependency.
// The kiosk opens the socket OUTBOUND (a candidate laptop is behind NAT). The first frame must authenticate: the session token plus
// HMAC(signingKey, "WS\nsid\ncounter\ntime"), counted against the same per-device counter as ordinary signed requests, so a captured
// auth frame cannot be replayed. After that the server pushes signed command documents and the kiosk answers with acks.
// Only text frames, ping/pong and close are supported; fragmented or binary frames close the socket with 1003.
import crypto from 'node:crypto';
import { hmacHex, safeEq } from '../kernel/util.js';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME = 64 * 1024;
const AUTH_TIMEOUT_MS = 10000;
const SKEW_MS = 120000;

export function encodeFrame(text, opcode = 0x1) {
  const body = Buffer.from(text);
  const n = body.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, n]) : n < 65536 ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x80 | opcode; b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })();
  return Buffer.concat([head, body]);
}

/** Pulls complete client frames out of `buf`. Returns { frames, rest } or { error }. Client frames must be masked. */
export function decodeFrames(buf) {
  const frames = [];
  let o = 0;
  while (buf.length - o >= 2) {
    const fin = (buf[o] & 0x80) !== 0;
    const opcode = buf[o] & 0x0f;
    const masked = (buf[o + 1] & 0x80) !== 0;
    let len = buf[o + 1] & 0x7f;
    let p = o + 2;
    if (len === 126) { if (buf.length - p < 2) break; len = buf.readUInt16BE(p); p += 2; } else if (len === 127) { if (buf.length - p < 8) break; const big = buf.readBigUInt64BE(p); if (big > BigInt(MAX_FRAME)) return { error: 1009 }; len = Number(big); p += 8; }
    if (len > MAX_FRAME) return { error: 1009 };
    if (!masked) return { error: 1002 };
    if (buf.length - p < 4 + len) break;
    const mask = buf.subarray(p, p + 4);
    const data = Buffer.from(buf.subarray(p + 4, p + 4 + len));
    for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
    if (!fin || opcode === 0x0 || opcode === 0x2) return { error: 1003 };
    frames.push({ opcode, data });
    o = p + 4 + len;
  }
  return { frames, rest: buf.subarray(o) };
}

export function attachKioskWs(server, ctx) {
  const B = ctx.svc;
  const open = new Set();
  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/v1/live/kiosk/ws') { socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n'); return socket.destroy(); }
    const key = req.headers['sec-websocket-key'];
    if (String(req.headers.upgrade || '').toLowerCase() !== 'websocket' || !key || req.headers['sec-websocket-version'] !== '13') { socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); return socket.destroy(); }
    const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    handle(socket);
  });

  function handle(socket) {
    let buf = Buffer.alloc(0);
    let session = null; // { sid, unsubscribe }
    let closed = false;
    const send = (obj) => { if (!closed) socket.write(encodeFrame(JSON.stringify(obj))); };
    const close = (code = 1000) => {
      if (closed) return;
      closed = true;
      clearTimeout(authTimer);
      session?.unsubscribe?.();
      open.delete(socket);
      try { const b = Buffer.alloc(2); b.writeUInt16BE(code); socket.write(Buffer.concat([Buffer.from([0x88, 2]), b])); } catch { /* gone */ }
      socket.end();
    };
    open.add(socket);
    const authTimer = setTimeout(() => close(1008), AUTH_TIMEOUT_MS);
    authTimer.unref?.();
    socket.on('error', () => close(1011));
    socket.on('close', () => { closed = true; clearTimeout(authTimer); session?.unsubscribe?.(); open.delete(socket); });
    socket.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      const r = decodeFrames(buf);
      if (r.error) return close(r.error);
      buf = r.rest;
      for (const f of r.frames) {
        if (f.opcode === 0x8) return close(1000);
        if (f.opcode === 0x9) { socket.write(encodeFrame(f.data.toString(), 0xa)); continue; }
        if (f.opcode === 0xa) continue;
        onText(f.data.toString()).catch((e) => { if (process.env.KIOSK_WS_DEBUG) console.error("kiosk-ws", e); close(1011); });
      }
    });

    async function onText(text) {
      let m;
      try { m = JSON.parse(text); } catch { return close(1003); }
      if (!session) return authenticate(m);
      if (m.t === 'ack' && m.id) {
        try { await B.kioskCommands.ack(session.sid, m.id, { seq: m.seq, result: m.result, at: m.at }); } catch { /* an ack for an unknown command is ignored */ }
      } else if (m.t === 'pong') session.lastPong = Date.now();
    }

    async function authenticate(m) {
      if (m.t !== 'auth') return close(1008);
      let claims;
      try { claims = await B.sessionToken.verify(m.token); } catch { return close(1008); }
      const counter = Number(m.counter);
      const time = Number(m.time);
      if (!Number.isInteger(counter) || counter < 1 || Math.abs(ctx.clock.now() - time) > SKEW_MS) return close(1008);
      const want = hmacHex(B.sessionToken.signingKey(claims.jti), ['WS', claims.sid, counter, time].join('\n'));
      if (!safeEq(want, String(m.sig))) return close(1008);
      const cas = await ctx.db.query('UPDATE proctoring_devices SET last_request_counter = $1 WHERE id = $2 AND session_id = $3 AND last_request_counter < $1', [counter, claims.did, claims.sid]);
      if (!cas.rowCount) return close(1008);
      const unsubscribe = B.kioskCommands.subscribe(claims.sid, (doc) => send({ t: 'cmd', doc }));
      session = { sid: claims.sid, unsubscribe, lastPong: Date.now() };
      send({ t: 'ready', serverTime: ctx.clock.now() });
      // Anything issued while the kiosk was disconnected is replayed now, in order.
      const pending = await B.kioskCommands.pending(claims.sid, Number(m.lastSeq) || 0);
      for (const doc of pending.commands) send({ t: 'cmd', doc });
    }
  }

  return { connections: () => open.size, closeAll: () => { for (const s of open) s.destroy(); open.clear(); } };
}
