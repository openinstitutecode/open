// node scripts/backup.js <backup-dir>   — copies encrypted evidence with a verifiable manifest. For the database run scripts/backup.sh (pg_dump).
import { backupEvidence, verifyBackup } from '../src/lib/backup.js';
const out = process.argv[2]; if (!out || !process.env.PROCTOR_EVIDENCE_DIR) { console.error('usage: PROCTOR_EVIDENCE_DIR=... node scripts/backup.js <backup-dir>'); process.exit(2); }
const m = backupEvidence(process.env.PROCTOR_EVIDENCE_DIR, out); const v = verifyBackup(out); console.log(`backed up ${m.fileCount} files; verification ${v.ok ? 'OK' : 'FAILED'}`); process.exit(v.ok ? 0 : 1);
