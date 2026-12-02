// Unit tests (PRO-B9-QA-003), third group: STUN/TURN parsing, validation and probing against a local UDP server.
import test from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import stunTurn, { parseIceUrl, stunMessage, parseStun } from '../src/services/b7/PRO-B7-MED-002.stun-turn-configuration.js';

const MAGIC = 0x2112a442;
test('unit: ICE URLs parse with default ports and reject anything that is not stun, stuns, turn or turns (PRO-B7-MED-002, PRO-B9-QA-003)', () => {
  assert.deepEqual({ ...parseIceUrl('stun:stun.example.org') }, { ...parseIceUrl('stun:stun.example.org') }); const a = parseIceUrl('stun:stun.example.org'); assert.equal(a.scheme, 'stun'); assert.equal(a.host, 'stun.example.org'); assert.equal(a.port, 3478); assert.equal(a.isTurn, false);
  const b = parseIceUrl('turns:relay.example.org:443?transport=tcp'); assert.equal(b.scheme, 'turns'); assert.equal(b.port, 443); assert.equal(b.transport, 'tcp'); assert.equal(b.isTurn, true); assert.equal(b.secure, true); assert.equal(parseIceUrl('stuns:s.example.org').port, 5349); assert.equal(parseIceUrl('TURN:r.example.org').scheme, 'turn');
  const v6 = parseIceUrl('turn:[2001:db8::1]:3479?transport=udp'); assert.equal(v6.host, '2001:db8::1'); assert.equal(v6.port, 3479);
  for (const bad of ['', null, undefined, 'http://x', 'stun:', 'stun:host:99999x', 'stun:host:1:2', 'turn:host?transport=sctp', ' ftp:host', 'stun:ho st']) assert.equal(parseIceUrl(bad), null, String(bad));
});

test('unit: STUN messages round-trip and the parser refuses short, foreign or truncated packets (PRO-B7-MED-002, PRO-B9-QA-003)', () => {
  const m = stunMessage(0x0001); assert.equal(m.bytes.length, 20); assert.equal(m.bytes.readUInt32BE(4), MAGIC); const p = parseStun(m.bytes); assert.equal(p.type, 1); assert.ok(p.txn.equals(m.txn)); assert.equal(p.mapped, null); assert.equal(p.errorCode, null);
  assert.equal(parseStun(Buffer.alloc(10)), null); const wrong = Buffer.from(m.bytes); wrong.writeUInt32BE(1234, 4); assert.equal(parseStun(wrong), null); const trunc = Buffer.from(m.bytes); trunc.writeUInt16BE(40, 2); assert.equal(parseStun(trunc), null, 'declared length longer than the packet');
  const xor = Buffer.alloc(12); xor.writeUInt16BE(0x0020, 0); xor.writeUInt16BE(8, 2); xor[5] = 1; xor.writeUInt16BE(54321 ^ 0x2112, 6); [203, 0, 113, 9].forEach((o, i) => { xor[8 + i] = o ^ [0x21, 0x12, 0xa4, 0x42][i]; }); const withMapped = stunMessage(0x0101, undefined, xor); const r = parseStun(withMapped.bytes); assert.deepEqual(r.mapped, { address: '203.0.113.9', port: 54321 });
  const err = Buffer.alloc(8); err.writeUInt16BE(0x0009, 0); err.writeUInt16BE(4, 2); err[6] = 4; err[7] = 1; assert.equal(parseStun(stunMessage(0x0113, undefined, err).bytes).errorCode, 401);
  const padded = Buffer.alloc(8 + 8); padded.writeUInt16BE(0x8028, 0); padded.writeUInt16BE(3, 2); padded.writeUInt16BE(0x0009, 8); padded.writeUInt16BE(4, 10); padded[14] = 4; padded[15] = 4; assert.equal(parseStun(stunMessage(0x0113, undefined, padded).bytes).errorCode, 404, 'attributes are padded to four bytes');
});

const svc = () => stunTurn.factory({ config: { media: { iceServers: [] } } });
const codes = (r) => r.issues.map((i) => i.code);
test('unit: ICE server validation names each problem (PRO-B7-MED-002, PRO-B9-QA-003)', () => {
  const s = svc(); assert.deepEqual(codes(s.validate([])), ['no_turn', 'no_servers']); assert.equal(s.validate([]).ok, false); assert.deepEqual(codes(s.validate('nope')), ['not_array']);
  let r = s.validate([{ urls: 'stun:s.example.org' }]); assert.equal(r.ok, true); assert.deepEqual(codes(r), ['no_turn']); assert.equal(r.stun, 1);
  r = s.validate([{ urls: ['stun:s.example.org', 'turns:t.example.org:443'], username: 'u', credential: 'c' }]); assert.deepEqual(r.issues, []); assert.equal(r.turn, 1);
  r = s.validate([{ urls: 'turn:t.example.org' }]); assert.ok(codes(r).includes('turn_credentials_missing')); assert.equal(r.ok, false);
  r = s.validate([{ urls: 'turn:t.example.org?transport=tcp', username: 'u', credential: 'c' }]); assert.ok(codes(r).includes('turn_tcp_clear')); assert.equal(r.ok, true, 'a warning does not make it invalid');
  r = s.validate([{ urls: 'bogus:x' }, { urls: 'stun:s.example.org:0' }]); assert.ok(codes(r).includes('bad_url')); assert.ok(codes(r).includes('bad_port'));
  r = s.validate([{ urls: 'stun:a' }, null, {}]); assert.equal(r.stun, 1); assert.throws(() => s.requireValid([]), (e) => e.status === 400); assert.equal(s.requireValid([{ urls: 'stun:a' }]).ok, true);
});

async function udpServer(handler) { const sock = dgram.createSocket('udp4'); await new Promise((r) => sock.bind(0, '127.0.0.1', r)); sock.on('message', (buf, rinfo) => handler(sock, buf, rinfo)); return { port: sock.address().port, close: () => sock.close() }; }
test('unit: the STUN and TURN probes judge real UDP answers, and time out on silence (PRO-B7-MED-002, PRO-B9-QA-003)', async () => {
  const s = svc(); const reply = (type, attrs) => (sock, buf, rinfo) => { const req = parseStun(buf); sock.send(stunMessage(type, Buffer.from(req.txn), attrs).bytes, rinfo.port, rinfo.address); };
  const xor = Buffer.alloc(12); xor.writeUInt16BE(0x0020, 0); xor.writeUInt16BE(8, 2); xor[5] = 1; xor.writeUInt16BE(40000 ^ 0x2112, 6); [127, 0, 0, 1].forEach((o, i) => { xor[8 + i] = o ^ [0x21, 0x12, 0xa4, 0x42][i]; });
  const stun = await udpServer(reply(0x0101, xor)); try { const r = await s.probeStun(`stun:127.0.0.1:${stun.port}`, { timeoutMs: 1500 }); assert.equal(r.ok, true); assert.equal(r.mapped.address, '127.0.0.1'); assert.ok(r.rttMs >= 0); } finally { stun.close(); }
  const wrongType = await udpServer(reply(0x0111)); try { const r = await s.probeStun(`stun:127.0.0.1:${wrongType.port}`, { timeoutMs: 1500 }); assert.equal(r.ok, false); assert.match(r.error, /unexpected STUN type 0x111/); } finally { wrongType.close(); }
  const err = Buffer.alloc(8); err.writeUInt16BE(0x0009, 0); err.writeUInt16BE(4, 2); err[6] = 4; err[7] = 1; const turn = await udpServer(reply(0x0113, err)); try { const r = await s.probeTurn(`turn:127.0.0.1:${turn.port}?transport=udp`, { timeoutMs: 1500 }); assert.equal(r.ok, true); assert.match(r.note, /401/); } finally { turn.close(); }
  const open = await udpServer(reply(0x0103)); try { const r = await s.probeTurn(`turn:127.0.0.1:${open.port}`, { timeoutMs: 1500 }); assert.equal(r.ok, true); assert.equal(r.open, true); } finally { open.close(); }
  const odd = await udpServer(reply(0x0104)); try { assert.equal((await s.probeTurn(`turn:127.0.0.1:${odd.port}`, { timeoutMs: 1500 })).ok, false); } finally { odd.close(); }
  const silent = await udpServer(() => {}); try { const r = await s.probeStun(`stun:127.0.0.1:${silent.port}`, { timeoutMs: 120 }); assert.deepEqual([r.ok, r.error], [false, 'timeout']); } finally { silent.close(); }
  const junk = await udpServer((sock, _b, rinfo) => sock.send(Buffer.from('not stun at all, just noise here'), rinfo.port, rinfo.address)); try { assert.equal((await s.probeStun(`stun:127.0.0.1:${junk.port}`, { timeoutMs: 150 })).error, 'timeout', 'a packet that is not STUN is ignored'); } finally { junk.close(); }
  assert.deepEqual(await s.probeStun('turn:x'), { ok: false, error: 'not a stun: URL' }); assert.deepEqual(await s.probeTurn('stun:x'), { ok: false, error: 'not a turn: URL' }); assert.deepEqual(await s.probeTurn('turn:127.0.0.1?transport=tcp'), { ok: false, error: 'only UDP TURN is probed here' });
});
