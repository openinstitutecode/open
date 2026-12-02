import dgram from 'node:dgram';
import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { j } from '../../kernel/util.js';
import { need, put, rows, nowIso } from './_util.js';

const MAGIC = 0x2112a442;
const SCHEMES = { stun: 3478, stuns: 5349, turn: 3478, turns: 5349 };
export const parseIceUrl = (u) => { const m = /^(stuns?|turns?):([^?:/\s]+|\[[0-9a-f:]+\])(?::(\d{1,5}))?(?:\?transport=(udp|tcp))?$/i.exec(String(u || '').trim()); if (!m) return null; const scheme = m[1].toLowerCase(); return { scheme, host: m[2].replace(/^\[|\]$/g, ''), port: m[3] ? Number(m[3]) : SCHEMES[scheme], transport: (m[4] || (scheme.endsWith('s') ? 'tcp' : 'udp')).toLowerCase(), secure: scheme.endsWith('s'), isTurn: scheme.startsWith('turn') }; };
/** RFC 5389 header: type(2) length(2) cookie(4) transaction(12). Binding request = 0x0001, Allocate request = 0x0003. */
export const stunMessage = (type, txn = crypto.randomBytes(12), attrs = Buffer.alloc(0)) => { const h = Buffer.alloc(20); h.writeUInt16BE(type, 0); h.writeUInt16BE(attrs.length, 2); h.writeUInt32BE(MAGIC, 4); txn.copy(h, 8); return { txn, bytes: Buffer.concat([h, attrs]) }; };
export function parseStun(buf) {
  if (buf.length < 20 || buf.readUInt32BE(4) !== MAGIC) return null; const type = buf.readUInt16BE(0); const len = buf.readUInt16BE(2); if (20 + len > buf.length) return null;
  const out = { type, txn: buf.subarray(8, 20), mapped: null, errorCode: null }; let p = 20;
  while (p + 4 <= 20 + len) { const at = buf.readUInt16BE(p), al = buf.readUInt16BE(p + 2); const v = buf.subarray(p + 4, p + 4 + al);
    if (at === 0x0020 && v.length >= 8 && v[1] === 1) { out.mapped = { address: [v[4] ^ 0x21, v[5] ^ 0x12, v[6] ^ 0xa4, v[7] ^ 0x42].join('.'), port: v.readUInt16BE(2) ^ 0x2112 }; }
    if (at === 0x0009 && v.length >= 4) out.errorCode = (v[2] & 7) * 100 + v[3];
    p += 4 + al + ((4 - (al % 4)) % 4); }
  return out;
}

export default defineService(
  { code: 'PRO-B7-MED-002', key: 'b7IceConfig', name: 'STUN/TURN Configuration Management', status: 'blackbox', limitations: 'URL/credential validation and the RFC 5389 binding and allocate probes are tested against a local UDP server written in the test. They were NOT run against a real STUN/TURN server (coturn or a managed relay), so relay allocation with credentials and TLS (stuns/turns) reachability are untested.' },
  (ctx) => ({
    /** Static validation of PROCTOR_ICE_SERVERS: syntax, TURN needs credentials, no cleartext TURN credentials on the open internet without TLS, at least one STUN and one TURN. */
    validate(servers = ctx.config.media?.iceServers || []) {
      const issues = []; let stun = 0, turn = 0;
      if (!Array.isArray(servers)) return { ok: false, issues: [{ level: 'error', code: 'not_array', message: 'iceServers must be a list' }], stun, turn };
      servers.forEach((s, i) => { for (const u of [].concat(s?.urls || [])) { const p = parseIceUrl(u); if (!p) { issues.push({ level: 'error', index: i, url: String(u), code: 'bad_url', message: 'not a stun:/stuns:/turn:/turns: URL' }); continue; }
        if (p.isTurn) { turn++; if (!s.username || !s.credential) issues.push({ level: 'error', index: i, url: u, code: 'turn_credentials_missing', message: 'TURN needs a username and credential' }); if (!p.secure && p.transport === 'tcp') issues.push({ level: 'warn', index: i, url: u, code: 'turn_tcp_clear', message: 'TURN over TCP without TLS exposes the relay to filtering and inspection' }); } else stun++;
        if (p.port < 1 || p.port > 65535) issues.push({ level: 'error', index: i, url: u, code: 'bad_port', message: 'port out of range' }); } });
      if (!turn) issues.push({ level: 'warn', code: 'no_turn', message: 'no TURN relay: candidates behind symmetric NAT or a school firewall cannot connect' }); if (!stun && !turn) issues.push({ level: 'error', code: 'no_servers', message: 'no ICE servers configured' });
      return { ok: !issues.some((x) => x.level === 'error'), issues, stun, turn };
    },
    /** One STUN binding exchange over UDP. Returns the reflexive address the server saw. */
    probeStun(url, { timeoutMs = 2000 } = {}) {
      const p = parseIceUrl(url); if (!p || p.isTurn) return Promise.resolve({ ok: false, error: 'not a stun: URL' });
      return this._udp(p, stunMessage(0x0001), timeoutMs, (r) => (r.type === 0x0101 ? { ok: true, mapped: r.mapped } : { ok: false, error: `unexpected STUN type 0x${r.type.toString(16)}` }));
    },
    /** An unauthenticated Allocate request: a live TURN server answers 401 (type 0x0113), which proves it is a TURN relay that is reachable. */
    probeTurn(url, { timeoutMs = 2000 } = {}) {
      const p = parseIceUrl(url); if (!p || !p.isTurn) return Promise.resolve({ ok: false, error: 'not a turn: URL' }); if (p.transport !== 'udp') return Promise.resolve({ ok: false, error: 'only UDP TURN is probed here' });
      const attrs = Buffer.from([0x00, 0x19, 0x00, 0x04, 17, 0, 0, 0]); // REQUESTED-TRANSPORT = UDP
      return this._udp(p, stunMessage(0x0003, crypto.randomBytes(12), attrs), timeoutMs, (r) => (r.type === 0x0113 && r.errorCode === 401 ? { ok: true, note: 'relay answered 401 as expected' } : r.type === 0x0103 ? { ok: true, note: 'relay allocated without credentials (open relay)', open: true } : { ok: false, error: `unexpected response 0x${r.type.toString(16)} ${r.errorCode ?? ''}` }));
    },
    _udp(p, msg, timeoutMs, judge) {
      return new Promise((resolve) => { const sock = dgram.createSocket(p.host.includes(':') ? 'udp6' : 'udp4'); const t0 = performance.now(); let done = false;
        const finish = (v) => { if (done) return; done = true; clearTimeout(timer); try { sock.close(); } catch { /* closed */ } resolve({ rttMs: Math.round((performance.now() - t0) * 10) / 10, ...v }); };
        const timer = setTimeout(() => finish({ ok: false, error: 'timeout' }), timeoutMs); timer.unref?.();
        sock.on('error', (e) => finish({ ok: false, error: String(e.message).slice(0, 120) }));
        sock.on('message', (buf) => { const r = parseStun(buf); if (!r || !r.txn.equals(msg.txn)) return; finish(judge(r)); });
        sock.send(msg.bytes, p.port, p.host, (e) => { if (e) finish({ ok: false, error: String(e.message).slice(0, 120) }); }); });
    },
    /** Validates and probes every configured server; each result is stored so operators see history. */
    async check(principal, { servers = ctx.config.media?.iceServers || [], timeoutMs = 2000 } = {}) {
      need(ctx, principal, 'video.manage'); const static_ = this.validate(servers); const results = [];
      for (const s of servers) for (const u of [].concat(s?.urls || [])) { const p = parseIceUrl(u); if (!p) continue; const r = p.isTurn ? await this.probeTurn(u, { timeoutMs }) : await this.probeStun(u, { timeoutMs });
        results.push({ url: u, kind: p.isTurn ? 'turn' : 'stun', ...r }); await put(ctx, 'b7_ice_probes', { url: String(u).slice(0, 300), kind: p.isTurn ? 'turn' : 'stun', ok: r.ok ? 1 : 0, rtt_ms: r.rttMs ?? null, detail: { error: r.error || null, mapped: r.mapped || null, note: r.note || null }, at: nowIso(ctx) }); }
      return { validation: static_, probes: results, reachable: results.filter((r) => r.ok).length, total: results.length };
    },
    async history(limit = 50) { return (await rows(ctx, 'SELECT url,kind,ok,rtt_ms,detail,at FROM b7_ice_probes ORDER BY at DESC LIMIT $1', [Math.min(200, limit)])).map((r) => ({ ...r, ok: Number(r.ok) === 1, detail: JSON.parse(r.detail) })); },
    requireValid(servers) { const v = this.validate(servers); if (!v.ok) throw badRequest('ICE configuration invalid', v.issues); return v; },
    _j: j,
  }),
);
