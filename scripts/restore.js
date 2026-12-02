// node scripts/restore.js <backup-dir> <target-dir> [--force]  — verifies the manifest, then restores the evidence files.
import { restoreEvidence } from '../src/lib/backup.js';
const [, , src, dst, flag] = process.argv; if (!src || !dst) { console.error('usage: node scripts/restore.js <backup-dir> <target-dir> [--force]'); process.exit(2); }
try { console.log(restoreEvidence(src, dst, { force: flag === '--force' })); } catch (e) { console.error('RESTORE REFUSED:', e.message); process.exit(1); }
