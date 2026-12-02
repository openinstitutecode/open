import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-SEC-022', key: 'storageReconciliation', name: 'Backup and Recovery Support', status: 'blackbox',
    limitations: 'Reconciliation of database rows against encrypted evidence files, plus evidence backup/restore with a verified manifest, are tested including a full-loss restore drill. The PostgreSQL side (scripts/backup.sh uses pg_dump) and offsite copies were NOT run: no PostgreSQL in this build environment. Rehearse it once on your server.', },
  (ctx) => ({
    async check() {
      const rows = (await ctx.db.query("SELECT id, session_id, state, received_bytes FROM proctoring_evidence WHERE state IN ('uploading','sealed')")).rows;
      const missing = [], present = new Set();
      for (const r of rows) {
        const dir = path.join(ctx.config.evidenceDir, r.session_id, r.id);
        const ok = fs.existsSync(dir) && fs.readdirSync(dir).some((f) => f.endsWith('.chunk'));
        if (r.state === 'sealed' && !ok) missing.push({ evidenceId: r.id, sessionId: r.session_id });
        present.add(`${r.session_id}/${r.id}`);
      }
      const orphans = [];
      if (fs.existsSync(ctx.config.evidenceDir)) {
        for (const s of fs.readdirSync(ctx.config.evidenceDir)) {
          const sd = path.join(ctx.config.evidenceDir, s);
          if (!fs.statSync(sd).isDirectory()) continue;
          for (const e of fs.readdirSync(sd)) if (!present.has(`${s}/${e}`)) orphans.push({ sessionId: s, evidenceId: e });
        }
      }
      return { ok: !missing.length, checkedRows: rows.length, missing, orphans };
    },
  }),
);
