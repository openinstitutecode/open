// Reference MEASUR portal: a small, runnable stand-in that implements the portal side of docs/INTEGRATION.md so the proctoring service can be
// integrated, demonstrated and tested end to end. It is NOT the production portal; copy the patterns, not the in-memory storage.
import http from 'node:http';
import crypto from 'node:crypto';
import { sha256, stable, hmacHex, safeEq } from '../src/kernel/util.js';

const b64u = (b) => Buffer.from(b).toString('base64url');

export function createPortal({ proctorUrl, webhookSecret, institutionId = 'measur', users = {}, exams = [], rosters = {}, contacts = {}, issuerUrl = '', clock = Date.now }) {
  let issuer = issuerUrl; // set to the real URL once the server is listening
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'portal-1', use: 'sig', alg: 'RS256' };
  const state = { events: [], submissions: [], contactLookups: [], loginFailures: 0 };
  const sign = (claims, ttl = 3600) => { const iat = Math.floor(clock() / 1000); const h = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'portal-1' })); const p = b64u(JSON.stringify({ iat, exp: iat + ttl, inst: institutionId, iss: issuer, ...claims })); const sig = crypto.sign('sha256', Buffer.from(`${h}.${p}`), privateKey).toString('base64url'); return `${h}.${p}.${sig}`; };
  const serviceToken = () => sign({ sub: 'portal', role: 'service' }, 300);
  const verifySig = (hdr, text) => { const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(hdr || ''); return !!m && Math.abs(clock() - Number(m[1])) < 300000 && safeEq(hmacHex(webhookSecret, `${m[1]}.${text}`), m[2]); };
  const proctor = async (method, path, body, token = serviceToken()) => { const r = await fetch(proctorUrl + path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
  const readBody = (req) => new Promise((res) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => res(Buffer.concat(c).toString('utf8'))); });

  const handler = async (req, res) => {
    const url = new URL(req.url, 'http://x'); const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    try {
      if (url.pathname === '/.well-known/openid-configuration') return send(200, { issuer, jwks_uri: `${issuer}/jwks.json` });
      if (url.pathname === '/jwks.json') return send(200, { keys: [jwk] });
      if (url.pathname === '/login' && req.method === 'POST') { // password check is a stand-in for the portal's real login
        const { username, password, totp } = JSON.parse((await readBody(req)) || '{}'); const u = users[username];
        if (!u || u.password !== password) { state.loginFailures++; return send(401, { error: 'bad credentials' }); }
        let amr = ['pwd'];
        if (u.mfa) { const v = await proctor('POST', '/v1/mfa/verify', { userRef: username, code: String(totp || '') }); if (v.status !== 200) return send(401, { error: 'mfa required', detail: v.body?.error?.code }); amr = ['pwd', 'mfa']; }
        return send(200, { token: sign({ sub: username, role: u.role, student_ref: u.studentRef, amr }) });
      }
      // ── pull API used by PRO-INTG-016 (signed by the proctoring service)
      const pathAndQuery = url.pathname + url.search;
      if (url.pathname === '/api/exams' && req.method === 'GET') { if (!verifySig(req.headers['x-proctor-signature'], pathAndQuery.replace('/api', ''))) return send(401, { error: 'bad signature' }); const since = url.searchParams.get('since'); const list = exams.filter((e) => !since || e.updatedAt > since); return send(200, { exams: list.map(({ updatedAt, ...e }) => e), nextCursor: exams.reduce((m, e) => (e.updatedAt > m ? e.updatedAt : m), since || '') }); }
      let m = /^\/api\/exams\/([^/]+)\/roster$/.exec(url.pathname);
      if (m && req.method === 'GET') { if (!verifySig(req.headers['x-proctor-signature'], pathAndQuery.replace('/api', ''))) return send(401, { error: 'bad signature' }); return send(200, { entries: rosters[decodeURIComponent(m[1])] || [] }); }
      m = /^\/api\/contacts\/([^/]+)$/.exec(url.pathname); // contact details never leave the portal except for a signed, per-message lookup
      if (m && req.method === 'GET') { const ref = decodeURIComponent(m[1]); if (!verifySig(req.headers['x-proctor-signature'], ref)) return send(401, { error: 'bad signature' }); state.contactLookups.push(ref); return contacts[ref] ? send(200, contacts[ref]) : send(404, { error: 'unknown' }); }
      // ── webhook receiver (every outbound event is signed; reject anything unsigned, stale or tampered)
      if (url.pathname === '/webhooks/proctoring' && req.method === 'POST') {
        const raw = await readBody(req); if (!verifySig(req.headers['x-proctor-signature'], raw)) return send(401, { error: 'bad signature' });
        const ev = JSON.parse(raw); if (state.events.some((e) => e.id === ev.id)) return send(200, { duplicate: true }); state.events.push(ev);
        if (ev.type === 'submission.accepted') { // exam-engine hand-off: pull the answers, re-hash, compare with what the candidate was told
          const sub = await proctor('GET', `/v1/sessions/${ev.sessionId}/submission`);
          const ok = sub.status === 200 && sha256(stable(sub.body.answers.map(({ questionRef, revision, answer }) => ({ questionRef, revision, answer })))) === ev.answersHash;
          state.submissions.push({ sessionId: ev.sessionId, ok, answers: sub.body.answers, receiptCode: ev.receiptCode });
        }
        return send(200, { ok: true });
      }
      if (url.pathname === '/_state') return send(200, state);
      send(404, { error: 'not found' });
    } catch (e) { send(500, { error: e.message }); }
  };
  const server = http.createServer(handler);
  return {
    server, state, sign, serviceToken, jwk,
    listen: (port = 0) => new Promise((r) => server.listen(port, () => { issuer = issuerUrl || `http://127.0.0.1:${server.address().port}`; r(issuer); })),
    close: () => new Promise((r) => server.close(r)),
    /** Push mode: sends every exam and roster to the proctoring service. */
    async pushAll() { const out = []; for (const e of exams) { const { updatedAt, ...ex } = e; out.push(await proctor('POST', '/v1/sync/exams', ex)); out.push(await proctor('POST', `/v1/sync/exams/${ex.examId}/roster`, { entries: rosters[ex.examId] || [] })); } return out; },
  };
}
