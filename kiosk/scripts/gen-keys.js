#!/usr/bin/env node
// Generates the Ed25519 key pair used to sign kiosk documents (policy, exit, command, blocklist, update, integrity manifest).
// The PRIVATE key goes to the server (PROCTOR_KIOSK_SIGNING_KEY) and to the release pipeline; the PUBLIC key is pinned in kiosk.config.json.
// Usage: node scripts/gen-keys.js [--kid k-2026-01] [--out ./keys]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] ? args[i + 1] : dflt; };
const out = path.resolve(opt('out', './keys'));
const kid = opt('kid', `k-${new Date().toISOString().slice(0, 7)}`);
fs.mkdirSync(out, { recursive: true, mode: 0o700 });
const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const privDer = privateKey.export({ format: 'der', type: 'pkcs8' });
const rawPub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64url');
fs.writeFileSync(path.join(out, `${kid}.private.b64`), `${privDer.toString('base64')}\n`, { mode: 0o600 });
fs.writeFileSync(path.join(out, `${kid}.pin.json`), `${JSON.stringify({ kid, publicKey: rawPub }, null, 2)}\n`);
process.stdout.write(`kid:       ${kid}\npublicKey: ${rawPub}\n\nServer:    export PROCTOR_KIOSK_SIGNING_KEY=$(cat ${path.join(out, `${kid}.private.b64`)}) PROCTOR_KIOSK_KID=${kid}\nKiosk:     add {"kid":"${kid}","publicKey":"${rawPub}"} to pinnedKeys in kiosk.config.json\nKeep the private key out of source control.\n`);
