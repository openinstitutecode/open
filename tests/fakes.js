import net from 'node:net';
import http from 'node:http';

/** Scripted SMTP server: EHLO (AUTH PLAIN LOGIN), AUTH, MAIL, RCPT, DATA, QUIT. Captures every accepted message. */
export function fakeSmtp({ user = 'mailer', pass = 'secret' } = {}) {
  const messages = []; const auths = [];
  const server = net.createServer((sock) => {
    let data = null, buf = ''; const w = (s) => sock.write(s + '\r\n'); let state = 'cmd', env = {};
    w('220 fake.smtp ready');
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      for (;;) {
        if (data !== null) { const i = buf.indexOf('\r\n.\r\n'); if (i < 0) return; const body = buf.slice(0, i); buf = buf.slice(i + 5); data = null; messages.push({ ...env, raw: body }); w('250 queued'); continue; }
        const i = buf.indexOf('\r\n'); if (i < 0) return; const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (state === 'login-user') { auths.push({ user: Buffer.from(line, 'base64').toString() }); state = 'login-pass'; w('334 UGFzc3dvcmQ6'); continue; }
        if (state === 'login-pass') { const ok = Buffer.from(line, 'base64').toString() === pass; state = 'cmd'; w(ok ? '235 ok' : '535 bad'); continue; }
        const c = line.split(' ')[0].toUpperCase();
        if (c === 'EHLO') { sock.write('250-fake.smtp\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n'); }
        else if (c === 'AUTH') { const parts = line.split(' '); if (parts[1].toUpperCase() === 'PLAIN') { const [, u, p] = Buffer.from(parts[2], 'base64').toString().split('\0'); auths.push({ user: u }); w(u === user && p === pass ? '235 ok' : '535 bad'); } else { state = 'login-user'; w('334 VXNlcm5hbWU6'); } }
        else if (c === 'MAIL') { env = { from: /<([^>]*)>/.exec(line)[1], to: [] }; w('250 ok'); }
        else if (c === 'RCPT') { env.to.push(/<([^>]*)>/.exec(line)[1]); w('250 ok'); }
        else if (c === 'DATA') { data = ''; w('354 go'); }
        else if (c === 'QUIT') { w('221 bye'); sock.end(); }
        else w('500 unknown');
      }
    });
  });
  const text = (m) => { const body = m.raw.split('\r\n\r\n').slice(1).join('\r\n\r\n'); return Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8'); };
  return { messages, auths, text, listen: () => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port))), close: () => new Promise((r) => { server.close(r); server.closeAllConnections?.(); }) };
}

/** Local HTTP server recording requests; `reply(req, bodyText)` may return [status, object]. */
export function fakeHttp(reply = () => [200, { ok: true }]) {
  const calls = [];
  const server = http.createServer((req, res) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => { const body = Buffer.concat(c).toString('utf8'); calls.push({ method: req.method, url: req.url, headers: req.headers, body }); const [st, obj] = reply(req, body); res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); }); });
  return { calls, listen: () => new Promise((r) => server.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${server.address().port}`))), close: () => new Promise((r) => { server.close(r); server.closeAllConnections?.(); }) };
}
