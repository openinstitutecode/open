// Evidence backup / restore with a verifiable manifest (PRO-SEC-022, QA-010). The database is backed up with pg_dump (scripts/backup.sh); this covers the encrypted evidence files.
// Backups hold ciphertext only: restoring them is useless without the master keys, which must be stored separately (docs/OPERATIONS.md).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const walk = (dir, base = dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name))]));

export function backupEvidence(evidenceDir, outDir, { now = () => new Date() } = {}) {
  fs.mkdirSync(outDir, { recursive: true }); const dataDir = path.join(outDir, 'evidence'); fs.cpSync(evidenceDir, dataDir, { recursive: true });
  const files = walk(dataDir).sort().map((rel) => ({ path: rel, bytes: fs.statSync(path.join(dataDir, rel)).size, sha256: sha(path.join(dataDir, rel)) }));
  const manifest = { version: 1, createdAt: now().toISOString(), fileCount: files.length, files };
  manifest.manifestSha256 = crypto.createHash('sha256').update(JSON.stringify({ ...manifest, manifestSha256: undefined })).digest('hex');
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1)); return manifest;
}
/** Re-hashes every file against the manifest: detects missing, altered and unexpected files. */
export function verifyBackup(outDir) {
  const m = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8')); const dataDir = path.join(outDir, 'evidence'); const problems = [];
  const expect = crypto.createHash('sha256').update(JSON.stringify({ ...m, manifestSha256: undefined })).digest('hex'); if (expect !== m.manifestSha256) problems.push({ file: 'manifest.json', problem: 'manifest altered' });
  const seen = new Set(); for (const f of m.files) { seen.add(f.path); const fp = path.join(dataDir, f.path); if (!fs.existsSync(fp)) problems.push({ file: f.path, problem: 'missing' }); else if (sha(fp) !== f.sha256) problems.push({ file: f.path, problem: 'altered' }); }
  for (const rel of walk(dataDir)) if (!seen.has(rel)) problems.push({ file: rel, problem: 'unexpected' });
  return { ok: problems.length === 0, fileCount: m.files.length, problems };
}
export function restoreEvidence(outDir, targetDir, { force = false } = {}) {
  const v = verifyBackup(outDir); if (!v.ok) throw new Error('backup failed verification: ' + JSON.stringify(v.problems.slice(0, 3)));
  if (fs.existsSync(targetDir) && fs.readdirSync(targetDir).length && !force) throw new Error('target is not empty; use force to overwrite');
  fs.mkdirSync(targetDir, { recursive: true }); fs.cpSync(path.join(outDir, 'evidence'), targetDir, { recursive: true }); return { restored: v.fileCount };
}
