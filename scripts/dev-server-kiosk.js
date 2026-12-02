// Dev server for running the kiosk against a real server. Seeds an exam with a roster, signs kiosk documents with a fresh Ed25519 key,
// writes a ready-to-use kiosk.config.json (devMode, pinned key) and prints a launch link for a candidate waiting to start.
// Usage:  node --experimental-sqlite --no-warnings scripts/dev-server-kiosk.js [port] [--host 0.0.0.0] [--out ./kiosk-dev]
//   --host   interface to listen on (default 127.0.0.1; use 0.0.0.0 when the kiosk runs in a Windows VM or another machine)
//   --public URL the kiosk should use to reach this server (default http://127.0.0.1:PORT)
// Run the kiosk afterwards with:  cd kiosk && set MEASUR_KIOSK_DEV=1 && npx electron . "<launch link>"
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const port = Number(args.find((a) => /^\d+$/.test(a)) || process.env.PORT || 4310);
const host = opt('host', '127.0.0.1');
const publicUrl = opt('public', `http://127.0.0.1:${port}`).replace(/\/+$/, '');
const outDir = path.resolve(opt('out', './kiosk-dev'));
const kioskDir = path.resolve(opt('kiosk', fileURLToPath(new URL('../kiosk', import.meta.url))));
const install = !args.includes('--no-install'); // by default the generated config and integrity manifest go straight into kiosk/
fs.mkdirSync(outDir, { recursive: true });

// A fresh signing key per run, pinned into the generated kiosk config.
const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const kid = `k-dev-${Date.now().toString(36)}`;
process.env.PROCTOR_KIOSK_SIGNING_KEY = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
process.env.PROCTOR_KIOSK_KID = kid;
const rawPub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64url');

const { boot, seedExam, UA } = await import('../tests/helpers.js');
const t = await boot({ realClock: true, PROCTOR_PUBLIC_BASE_URL: publicUrl });
await seedExam(t, { examId: 'EX1', students: ['S1', 'S2'], questions: ['q1', 'q2', 'q3'] });

const out = { base: publicUrl, examId: 'EX1', kid, candidates: {} };
for (const student of ['S1', 'S2']) {
  const tok = t.jwt(student, 'candidate', { student_ref: student });
  let r = await t.api('POST', '/v1/exams/EX1/enter', { token: tok, headers: { 'user-agent': UA } });
  if (r.status !== 200) throw new Error(`enter ${student}: ${JSON.stringify(r.body)}`);
  const sid = r.body.sessionId || r.body.id;
  const notice = (await t.api('GET', `/v1/sessions/${sid}/notice`, { token: tok })).body;
  r = await t.api('POST', `/v1/sessions/${sid}/consent`, { token: tok, body: { noticeHash: notice.hash, acknowledgements: notice.requiredAcknowledgements } });
  if (r.status !== 200) throw new Error(`consent ${student}: ${JSON.stringify(r.body)}`);
  r = await t.api('POST', `/v1/sessions/${sid}/kiosk-launch`, { token: tok });
  if (r.status !== 200) throw new Error(`kiosk-launch ${student}: ${JSON.stringify(r.body)}`);
  out.candidates[student] = { sessionId: sid, candidateToken: tok, launchUrl: r.body.url, launchExpiresInSec: r.body.expiresInSec };
}
// Staff tokens for exercising commands / exit permits from curl.
out.staff = { supervisor: t.jwt('sup1', 'supervisor', { amr: ['pwd', 'mfa'] }), invigilator: t.jwt('inv1', 'invigilator', { amr: ['pwd', 'mfa'] }), admin: t.jwt('adm1', 'admin', { amr: ['pwd', 'mfa'] }) };

const kioskCfg = {
  apiBase: publicUrl, allowedApiHosts: [new URL(publicUrl).host], pinnedKeys: [{ kid, publicKey: rawPub }],
  devMode: true, maxOfflineMinutes: 10, clockServers: [], uiLanguage: 'en', allowedUpdateHosts: [], signerPin: null,
};
fs.writeFileSync(path.join(outDir, 'kiosk.config.json'), JSON.stringify(kioskCfg, null, 2));
fs.writeFileSync(path.join(outDir, 'dev-session.json'), JSON.stringify(out, null, 2));

// The kiosk refuses to start an exam from files that differ from a signed manifest (PR016), also in dev mode, so the dev server signs one
// for the files as they are right now. Build the native addon BEFORE starting this script, and re-run it after changing any kiosk file.
const { buildManifest } = await import('../kiosk/src/core/integrity.js');
const pkgVersion = JSON.parse(fs.readFileSync(path.join(kioskDir, 'package.json'), 'utf8')).version;
const manifestBody = await buildManifest(kioskDir, { codeDirs: ['src', 'native/build/Release'], version: pkgVersion });
delete manifestBody.typ; delete manifestBody.iat;
const manifestDoc = t.ctx.svc.kioskSigning.sign('integrity', manifestBody);
fs.writeFileSync(path.join(outDir, 'integrity.manifest.json'), `${JSON.stringify(manifestDoc)}\n`);
if (install) {
  fs.writeFileSync(path.join(kioskDir, 'kiosk.config.json'), JSON.stringify(kioskCfg, null, 2));
  fs.writeFileSync(path.join(kioskDir, 'integrity.manifest.json'), `${JSON.stringify(manifestDoc)}\n`);
}
const addon = fs.existsSync(path.join(kioskDir, 'native/build/Release/measur_native.node'));
console.log(`Integrity manifest signed for ${Object.keys(manifestDoc.payload.files).length} files (native addon ${addon ? 'INCLUDED' : 'not built: the kiosk will run on its JavaScript guards only'}).`);

const server = http.createServer((await import('../src/api/server.js')).createHandler(t.ctx));
await new Promise((r) => server.listen(port, host, r));
console.log(`\nMEASUR kiosk dev server listening on ${host}:${port}  (clients use ${publicUrl})`);
console.log(install ? `kiosk.config.json and integrity.manifest.json written into ${kioskDir}` : `Kiosk config written to ${path.join(outDir, 'kiosk.config.json')}; copy it and integrity.manifest.json into kiosk/`);
console.log(`Session details written to ${path.join(outDir, 'dev-session.json')}`);
console.log(`\nLaunch link (candidate S1, one time, valid ${out.candidates.S1.launchExpiresInSec}s):\n${out.candidates.S1.launchUrl}\n`);
console.log(`Second link (candidate S2):\n${out.candidates.S2.launchUrl}\n`);
