import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import fs from 'node:fs';

export default defineService(
  { code: 'PRO-B8-ADM-003', key: 'b8AdmRegister', name: "Feature Implementation Register", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** Reads the newest delivered register (BATCH*_FEATURE_REGISTER.json) and lets an administrator filter and search it. The colours are the register's own; this service computes nothing about them. */
    load(dir = process.env.PROCTOR_REGISTER_DIR || new URL('../../../', import.meta.url).pathname) {
      const names = fs.readdirSync(dir).filter((n) => /^BATCH\d+_FEATURE_REGISTER\.json$/.test(n)).sort((a, b) => Number(b.match(/\d+/)[0]) - Number(a.match(/\d+/)[0])); if (!names.length) return null;
      const doc = JSON.parse(fs.readFileSync(dir + names[0], 'utf8')); return { file: names[0], rows: doc.rows || [], summary: doc.summary || {} };
    },
    query(p, q = {}, dir) {
      need(ctx, p, 'admin.console', 'report.view'); const reg = this.load(dir); if (!reg) return { found: false, items: [] }; const pg = pageOf(q); const colour = q.colour ? String(q.colour).toUpperCase() : null; const area = q.area ? String(q.area).toUpperCase() : null; const text = q.q ? String(q.q).toLowerCase().slice(0, 60) : null;
      let list = reg.rows; if (colour) list = list.filter((r) => r.colour === colour); if (area) list = list.filter((r) => String(r.feature_code).includes(`-${area}-`)); if (text) list = list.filter((r) => `${r.feature_code} ${r.feature_name}`.toLowerCase().includes(text));
      const tally = {}; for (const r of reg.rows) tally[r.colour] = (tally[r.colour] || 0) + 1; return { found: true, file: reg.file, tally, ...paged(list.map((r) => ({ code: r.feature_code, name: r.feature_name, colour: r.colour, service: r.service_code || null, limitation: r.limitations || '' })), pg), total: list.length };
    },
  }),
);
