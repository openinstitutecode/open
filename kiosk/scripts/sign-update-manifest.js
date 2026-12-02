#!/usr/bin/env node
// Prints the register-release request body for an installer: size and sha256 are computed from the file itself, so they cannot be mistyped.
// The server signs the manifest on demand (PRO-KSK-010); this script only prepares the request.
// Usage: node scripts/sign-update-manifest.js <installer> --platform windows --arch x64 --version 1.2.0 --url https://dl.example.org/k.exe [--mandatory] [--min 1.1.0]
import fs from 'node:fs';
import crypto from 'node:crypto';

const [file, ...rest] = process.argv.slice(2);
const opt = (n) => { const i = rest.indexOf(`--${n}`); return i >= 0 ? rest[i + 1] : undefined; };
if (!file || !fs.existsSync(file)) { process.stderr.write('usage: sign-update-manifest.js <installer> --platform --arch --version --url [--mandatory] [--min]\n'); process.exit(2); }
for (const r of ['platform', 'arch', 'version', 'url']) if (!opt(r)) { process.stderr.write(`--${r} is required\n`); process.exit(2); }
const hash = crypto.createHash('sha256');
await new Promise((res, rej) => fs.createReadStream(file).on('data', (d) => hash.update(d)).on('end', res).on('error', rej));
const body = { platform: opt('platform'), arch: opt('arch'), version: opt('version'), url: opt('url'), sha256: hash.digest('hex'), size: fs.statSync(file).size, mandatory: rest.includes('--mandatory'), ...(opt('min') ? { minVersion: opt('min') } : {}) };
process.stdout.write(`${JSON.stringify(body, null, 2)}\nPOST this to /v1/admin/kiosk/releases, then /v1/admin/kiosk/releases/<id>/publish.\n`);
