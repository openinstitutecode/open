import { defineService } from '../../kernel/define.js';
import { hmacHex, iso } from '../../kernel/util.js';

const PRINCIPAL = (ctx) => ({ userRef: 'portal-pull', roles: ['service'], inst: ctx.config.institutionId, mfa: true });

export default defineService(
  {
    code: 'PRO-INTG-016', key: 'portalPull', name: 'Portal Pull Synchronisation', status: 'blackbox',
    limitations: 'Pulls exams (GET {PROCTOR_PORTAL_API_URL}/exams?since=) and rosters (GET .../exams/:id/roster) with a signed request, then upserts them through the same validated code path as the push endpoints. Tested only against the bundled reference portal (portal-reference/server.js); the real MEASUR portal does not expose this API yet, so its field names and paging behaviour are the contract in docs/INTEGRATION.md rather than something verified against it.',
  },
  (ctx) => {
    const fx = (...a) => (ctx.fetchImpl || globalThis.fetch)(...a);
    const get = async (pathAndQuery) => {
      const base = ctx.config.channels.pullBaseUrl; const ts = ctx.clock.now();
      const res = await fx(base.replace(/\/$/, '') + pathAndQuery, { headers: { 'x-proctor-signature': `t=${ts},v1=${hmacHex(ctx.config.webhook.secret, `${ts}.${pathAndQuery}`)}` }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`portal HTTP ${res.status} for ${pathAndQuery.split('?')[0]}`);
      return res.json();
    };
    const state = async (resource, fields) => {
      const cur = (await ctx.db.query('SELECT resource FROM portal_pull_state WHERE resource=$1', [resource])).rows[0];
      const keys = Object.keys(fields);
      if (cur) await ctx.db.query(`UPDATE portal_pull_state SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(', ')} WHERE resource=$1`, [resource, ...Object.values(fields)]);
      else await ctx.db.query(`INSERT INTO portal_pull_state (resource, ${keys.join(', ')}) VALUES ($1, ${keys.map((_, i) => `$${i + 2}`).join(', ')})`, [resource, ...Object.values(fields)]);
    };
    const svc = {
      configured() { return !!ctx.config.channels.pullBaseUrl; },
      async pullExams() {
        const p = PRINCIPAL(ctx); const cur = (await ctx.db.query("SELECT cursor FROM portal_pull_state WHERE resource='exams'")).rows[0];
        try {
          const doc = await get(`/exams${cur?.cursor ? `?since=${encodeURIComponent(cur.cursor)}` : ''}`); let n = 0; const failed = [];
          for (const e of doc.exams || []) { try { await ctx.svc.examSchedule.upsert(p, e); n++; } catch (err) { failed.push({ examId: e.examId, error: err.message }); } }
          await state('exams', { cursor: doc.nextCursor || cur?.cursor || null, last_ok_at: ctx.nowIso(), last_error: failed.length ? JSON.stringify(failed).slice(0, 500) : null, last_count: n });
          return { upserted: n, failed, examIds: (doc.exams || []).map((e) => e.examId) };
        } catch (e) { await state('exams', { last_error: String(e.message).slice(0, 300) }); throw e; }
      },
      async pullRoster(examId) {
        const doc = await get(`/exams/${encodeURIComponent(examId)}/roster`);
        const r = await ctx.svc.studentRegistry.syncRoster(PRINCIPAL(ctx), examId, doc.entries || []);
        await state(`roster:${examId}`, { last_ok_at: ctx.nowIso(), last_error: null, last_count: (doc.entries || []).length });
        return r;
      },
      /** Exams, then the roster of every exam that is open now or opens within 24 h. */
      async runAll() {
        if (!svc.configured()) return { configured: false };
        const out = { exams: await svc.pullExams(), rosters: {} };
        const rows = (await ctx.db.query("SELECT exam_id FROM portal_exams WHERE status IN ('scheduled','open') AND closes_at > $1 AND opens_at < $2", [ctx.nowIso(), iso(ctx.clock.now() + 24 * 3600e3)])).rows;
        for (const r of rows) { try { out.rosters[r.exam_id] = await svc.pullRoster(r.exam_id); } catch (e) { out.rosters[r.exam_id] = { error: e.message }; await ctx.svc.opsAlerts.raise('portal_pull', `roster:${r.exam_id}`, { error: e.message }).catch(() => {}); } }
        await ctx.svc.opsAlerts.resolve('portal_pull', 'exams').catch(() => {});
        return out;
      },
      async status() { return { configured: svc.configured(), state: (await ctx.db.query('SELECT * FROM portal_pull_state ORDER BY resource')).rows }; },
    };
    return svc;
  },
);
