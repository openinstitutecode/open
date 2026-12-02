// Minimal SMTP submission client (RFC 5321/4954/3207) over node:net/node:tls. No dependencies.
// URL forms: smtps://user:pass@host:465 (implicit TLS)  |  smtp://user:pass@host:587 (STARTTLS when offered; ?starttls=require to insist; ?starttls=off to skip).
import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';

const bad = (s) => /[\r\n]/.test(String(s));
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const wrap76 = (s) => s.replace(/(.{76})/g, '$1\r\n');

export function buildMessage({ from, to, subject, text, date = new Date(), messageId }) {
  for (const v of [from, to, subject]) if (bad(v)) throw new Error('header injection refused');
  const id = messageId || `<${crypto.randomUUID()}@${(from.split('@')[1] || 'localhost').replace(/[>\s]/g, '')}>`;
  const subj = /^[\x20-\x7e]*$/.test(subject) ? subject : `=?UTF-8?B?${b64(subject)}?=`;
  return ['From: ' + from, 'To: ' + to, 'Subject: ' + subj, 'Date: ' + date.toUTCString(), 'Message-ID: ' + id, 'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', wrap76(b64(text)), ''].join('\r\n');
}

export async function sendMail({ url, from, to, subject, text, timeoutMs = 15000, tlsOptions = {} }) {
  const u = new URL(url); const implicit = u.protocol === 'smtps:'; const port = Number(u.port) || (implicit ? 465 : 587);
  const mode = u.searchParams.get('starttls') || 'auto';
  const user = decodeURIComponent(u.username || ''), pass = decodeURIComponent(u.password || '');
  const addr = (s) => (/<([^>]+)>/.exec(s) || [null, s])[1];
  const message = buildMessage({ from, to, subject, text });
  let sock = implicit ? tls.connect({ host: u.hostname, port, servername: u.hostname, ...tlsOptions }) : net.connect({ host: u.hostname, port });
  sock.setTimeout(timeoutMs);
  let buf = ''; let waiter = null; let failed = null;
  const feed = (d) => { buf += d.toString('utf8'); pump(); };
  const pump = () => {
    if (!waiter) return; const lines = buf.split('\r\n'); if (lines.length < 2) return;
    const done = []; for (let i = 0; i < lines.length - 1; i++) { done.push(lines[i]); if (/^\d{3} /.test(lines[i]) || /^\d{3}$/.test(lines[i])) { buf = lines.slice(i + 1).join('\r\n'); const w = waiter; waiter = null; return w.resolve({ code: Number(lines[i].slice(0, 3)), lines: done }); } }
  };
  const attach = () => { sock.on('data', feed); sock.on('error', (e) => { failed = e; waiter?.reject(e); }); sock.on('timeout', () => { const e = new Error('SMTP timeout'); failed = e; waiter?.reject(e); sock.destroy(); }); sock.on('close', () => { if (waiter) waiter.reject(failed || new Error('SMTP connection closed')); }); };
  attach();
  const read = () => new Promise((resolve, reject) => { if (failed) return reject(failed); waiter = { resolve, reject }; pump(); });
  const send = async (line, expect) => { sock.write(line + '\r\n'); const r = await read(); if (!expect.includes(r.code)) throw new Error(`SMTP ${r.code}: ${r.lines.join(' ').slice(0, 200)}`); return r; };
  try {
    let r = await read(); if (r.code !== 220) throw new Error('SMTP greeting ' + r.code);
    r = await send('EHLO measur-proctoring', [250]);
    if (!implicit && mode !== 'off') {
      const can = r.lines.some((l) => /STARTTLS/i.test(l));
      if (can) {
        await send('STARTTLS', [220]); sock.removeAllListeners('data'); sock.removeAllListeners('close'); sock.removeAllListeners('error');
        sock = tls.connect({ socket: sock, servername: u.hostname, ...tlsOptions }); sock.setTimeout(timeoutMs); buf = ''; attach();
        await new Promise((res, rej) => { sock.once('secureConnect', res); sock.once('error', rej); });
        r = await send('EHLO measur-proctoring', [250]);
      } else if (mode === 'require') throw new Error('SMTP server does not offer STARTTLS');
    }
    if (user) {
      const auth = r.lines.find((l) => /AUTH/i.test(l)) || '';
      if (/PLAIN/i.test(auth)) await send('AUTH PLAIN ' + b64(`\0${user}\0${pass}`), [235]);
      else { await send('AUTH LOGIN', [334]); await send(b64(user), [334]); await send(b64(pass), [235]); }
    }
    await send(`MAIL FROM:<${addr(from)}>`, [250]); await send(`RCPT TO:<${addr(to)}>`, [250, 251]); await send('DATA', [354]);
    await send(message.replace(/^\./gm, '..') + '\r\n.', [250]);
    await send('QUIT', [221]).catch(() => {});
    return { accepted: true };
  } finally { sock.destroy(); }
}
