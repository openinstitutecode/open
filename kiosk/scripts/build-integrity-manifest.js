#!/usr/bin/env node
// Hashes every shipped code file and writes integrity.manifest.json signed with the release key (typ "integrity"). Run after the native
// addon is built and before packaging; the kiosk refuses to run enforce-mode exams when any file differs from this manifest.
// Usage: PROCTOR_KIOSK_SIGNING_KEY=<base64 pkcs8> PROCTOR_KIOSK_KID=<kid> node scripts/build-integrity-manifest.js
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildManifest } from '../src/core/integrity.js';
import { canonical } from '../src/core/util.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const key = process.env.PROCTOR_KIOSK_SIGNING_KEY;
const kid = process.env.PROCTOR_KIOSK_KID;
if (!key || !kid) { process.stderr.write('PROCTOR_KIOSK_SIGNING_KEY and PROCTOR_KIOSK_KID are required\n'); process.exit(2); }
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const payload = await buildManifest(root, { codeDirs: ['src', 'native/build/Release'], version });
const privateKey = crypto.createPrivateKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'pkcs8' });
const doc = { payload, kid, sig: crypto.sign(null, Buffer.from(canonical(payload)), privateKey).toString('base64url') };
fs.writeFileSync(path.join(root, 'integrity.manifest.json'), `${JSON.stringify(doc)}\n`);
process.stdout.write(`manifest: ${Object.keys(payload.files).length} files, version ${version}, kid ${kid}\n`);
